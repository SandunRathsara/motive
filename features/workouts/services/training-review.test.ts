import { createPlanRepository, planExportSection, registerPlanChangeKinds } from '@/features/plan';
import { applyPlanChangeIn, backdateStartingPlanIn, declinePlanChangeIn, revertPlanChangeIn } from '@/features/plan/verification';
import type { SqlExecutor } from '@/lib/persistence';
import { starterSessionTemplate } from '../workouts.content';
import { trainingWeekBounds } from '../workouts.schedule';
import type { TemplateExercise } from '../workouts.schemas';
import { counterIds, day, fakeClock, minute, openTestRecord, utcOffset } from './service-test-kit';
import { createTrainingReview } from './training-review';
import { trainingLogExportSection } from './training-log-export-section';
import { createWorkoutRepository } from './workout-repository';
import { createWorkoutService } from './workout-service';

const now = Date.UTC(2026, 11, 7, 10); // Monday 7 Dec 2026
const monday = (weeksAgo: number) => trainingWeekBounds(now, utcOffset).startMs - weeksAgo * 7 * day;
let db: SqlExecutor;
let review: ReturnType<typeof createTrainingReview>;

beforeEach(async () => {
  db = await openTestRecord(undefined, monday(3));
  await db.exec('PRAGMA foreign_keys = ON');
  await db.transaction((tx) => backdateStartingPlanIn(tx, monday(3), { weeklySessionTarget: 4 }));
  review = createTrainingReview({ connection: db, offsetAt: utcOffset });
  registerPlanChangeKinds(review.kinds);
});
afterEach(async () => { await db.close(); });

const change = async (number: number) => (await planExportSection.read(db)).records
  .flatMap((record) => (record.kind === 'planChange' && record.number === number ? [record] : []))[0];
const reviews = async () => (await trainingLogExportSection.read(db)).records.filter((record) => (record as { kind: string }).kind === 'trainingReview');

/** Flat sessions Stall on the third; gaining ones never do. */
async function session(startedAt: number, load: number, reps: (exercise: TemplateExercise) => number) {
  const repository = createWorkoutRepository(db);
  const id = `s-${startedAt}`;
  await repository.insertSession({
    id, templateId: starterSessionTemplate.id, startedAt, endedAt: startedAt + 60 * minute, completed: true, deload: false,
    prescription: { templateName: starterSessionTemplate.name, exercises: starterSessionTemplate.exercises },
  });
  for (const exercise of starterSessionTemplate.exercises) {
    for (let index = 0; index < exercise.workingSets; index++) {
      await repository.insertSet({
        id: `${id}-${exercise.id}-${index}`, sessionId: id, templateExerciseId: exercise.id, exerciseId: exercise.exerciseId,
        index, type: 'working', loadKg: 40 + load * exercise.incrementKg, reps: reps(exercise), committedAt: startedAt + minute, editedAt: null,
      });
    }
  }
}
const flat = (startedAt: number) => session(startedAt, 0, ({ repRange }) => repRange.min + 1);
const gaining = (startedAt: number, step: number) => session(startedAt, step, ({ repRange }) => repRange.max);
async function gainingWeeks(perWeek: number) {
  let step = 0;
  for (const week of [3, 2, 1]) for (let index = 0; index < perWeek; index++) await gaining(monday(week) + index * day + 60 * minute, step++);
}

test('Frequency Change down is proposed once per closed week, with 3 weeks of evidence', async () => {
  await gainingWeeks(2);
  await review.runIfDue(now);
  await review.runIfDue(now + minute);
  expect(await reviews()).toHaveLength(1);
  expect(await change(1)).toMatchObject({
    changeKind: 'frequency', state: 'proposed', direction: 'down', before: 4, after: 3,
    snapshot: { version: 1, programWeeks: 3, proposedTarget: 3, weeks: [{ completed: 2, target: 4 }, { completed: 2, target: 4 }, { completed: 2, target: 4 }] },
  });
  await review.runIfDue(now + 7 * day);
  expect(await change(1)).toMatchObject({ state: 'superseded', supersededBy: 'nextReview' });
  expect(await reviews()).toHaveLength(2);
});

const damageSession = (id: string) => db.run("UPDATE workout_session SET prescription_json = '{}' WHERE id = ?", [id]);
/** All of a workout's sets of one exercise, or of every exercise. */
const damageSets = (id: string, templateExerciseId = '%') => db.run("UPDATE set_entry SET exercise_id = '' WHERE session_id = ? AND template_exercise_id LIKE ?", [id, templateExerciseId]);
const outcomeOf = async (kind: string) => (await reviews()).flatMap((entry) => (entry as unknown as { outcomes: { kind: string }[] }).outcomes).filter((outcome) => outcome.kind === kind);

test.each([
  ['session', damageSession, 'unreadableWorkouts'],
  // Its stored `completed` still tells that it was done.
  ['workout’s sets', damageSets, 'onTarget'],
])('an unreadable %s is not a missed one: nothing is proposed from a count that leaves it out, and the review is recorded', async (_, damage, reason) => {
  await db.transaction((tx) => backdateStartingPlanIn(tx, monday(3), { weeklySessionTarget: 2 }));
  // On target in the last week only, and that week holds the damage.
  let step = 0;
  for (const at of [monday(3), monday(2), monday(1), monday(1) + day]) await gaining(at + 60 * minute, step++);
  await damage(`s-${monday(1) + 60 * minute}`);
  await review.runIfDue(now);
  await review.runIfDue(now + minute);
  expect(await change(1)).toBeUndefined();
  expect(await reviews()).toHaveLength(1);
  expect(await outcomeOf('frequency')).toEqual([{ kind: 'frequency', outcome: 'noFire', reason }]);
});

test('a finished workout marked not completed by an edit, with only unreadable sets left, may still have counted', async () => {
  await db.transaction((tx) => backdateStartingPlanIn(tx, monday(3), { weeklySessionTarget: 1 }));
  await gaining(monday(1) + 60 * minute, 0);
  const id = `s-${monday(1) + 60 * minute}`;
  await damageSets(id);
  await db.run('UPDATE workout_session SET completed = 0 WHERE id = ?', [id]);
  const evaluation = await db.transaction((tx) => review.kinds[1].evaluate(tx, now));
  expect(evaluation).toEqual({ status: 'noFire', reason: 'onTarget' });
  await db.transaction((tx) => backdateStartingPlanIn(tx, monday(3), { weeklySessionTarget: 2 }));
  await gaining(monday(1) + day, 1);
  expect(await db.transaction((tx) => review.kinds[1].evaluate(tx, now))).toEqual({ status: 'noFire', reason: 'unreadableWorkouts' });
});

test('a proposal that holds either way is made, and says a workout couldn’t be read', async () => {
  await gainingWeeks(2);
  await damageSession(`s-${monday(1) + 60 * minute}`);
  await review.runIfDue(now);
  const proposed = await change(1);
  expect(proposed).toMatchObject({ changeKind: 'frequency', state: 'proposed', after: 3 });
  expect((proposed.snapshot as { weeks: unknown[] }).weeks).toEqual([
    { weekStartDay: '2026-11-16', completed: 2, target: 4 }, { weekStartDay: '2026-11-23', completed: 2, target: 4 },
    { weekStartDay: '2026-11-30', completed: 1, unreadable: 1, target: 4 },
  ]);
  expect(await reviews()).toHaveLength(1);
});

test('a workout whose own date is damaged may belong to any week', async () => {
  await gainingWeeks(3);
  await damageSession(`s-${monday(1) + 60 * minute}`);
  await db.run('UPDATE workout_session SET started_at = -1 WHERE id = ?', [`s-${monday(1) + 60 * minute}`]);
  await review.runIfDue(now);
  expect(await change(1)).toBeUndefined();
  expect(await outcomeOf('frequency')).toEqual([{ kind: 'frequency', outcome: 'noFire', reason: 'unreadableWorkouts' }]);
});

test('skipped weeks are not replayed: one review covers the week that closed last', async () => {
  await review.runIfDue(now + 28 * day);
  expect(await reviews()).toMatchObject([{ weekStartDay: '2026-12-28' }]);
});

test('a new plan is calmly quiet: no review before a week has closed, no proposal before 3 full weeks', async () => {
  await db.transaction((tx) => backdateStartingPlanIn(tx, now - minute));
  await review.runIfDue(now);
  expect(await reviews()).toEqual([]);
  await review.runIfDue(now + 7 * day);
  expect(await reviews()).toMatchObject([{ outcomes: [
    { kind: 'deload', outcome: 'noFire', reason: 'tooLittleHistory' }, { kind: 'frequency', outcome: 'noFire', reason: 'programTooNew' },
  ] }]);
  expect(await change(1)).toBeUndefined();
});

test('a failed review leaves nothing behind and runs again at the next open', async () => {
  await gainingWeeks(2);
  await db.exec("CREATE TRIGGER block BEFORE INSERT ON training_review BEGIN SELECT RAISE(ABORT, 'no'); END;");
  await expect(review.runIfDue(now)).rejects.toMatchObject({ code: 'writeFailed' });
  expect(await change(1)).toBeUndefined();
  await db.exec('DROP TRIGGER block');
  await review.runIfDue(now);
  expect(await change(1)).toMatchObject({ state: 'proposed' });
});

test('a workout with an unreadable set is not a Stall for the reps that set held', async () => {
  // One rep more in the last workout; without its first sets it reads as fewer reps than before.
  for (const [week, extra] of [[3, 1], [2, 1], [1, 2]]) await session(monday(week) + day, 0, ({ repRange }) => repRange.min + extra);
  await db.run("UPDATE set_entry SET exercise_id = '' WHERE session_id = ? AND set_index = 0", [`s-${monday(1) + day}`]);
  await review.runIfDue(now);
  expect(await outcomeOf('deload')).toEqual([{ kind: 'deload', outcome: 'noFire', reason: 'unreadableWorkouts' }]);
});

describe('Deload', () => {
  beforeEach(async () => { for (const week of [3, 2, 1]) await flat(monday(week) + 3 * day); });

  test('outranks Frequency Change, which is held and offered when the slot frees', async () => {
    await review.runIfDue(now);
    expect(await change(1)).toMatchObject({ changeKind: 'deload', direction: null, after: 4, snapshot: { eligibleCount: 5, stalledCount: 5, sessions: 4 } });
    expect((await planExportSection.read(db)).records).toContainEqual(expect.objectContaining({ kind: 'heldPlanChange', changeKind: 'frequency' }));
    await db.transaction((tx) => declinePlanChangeIn(tx, 1, now + minute));
    expect(await change(2)).toMatchObject({ changeKind: 'frequency', state: 'proposed', after: 3 });
  });

  test('halves the next N sessions, keeps their loads, stays out of progression, then ends by itself', async () => {
    await review.runIfDue(now);
    const clock = fakeClock(now + minute);
    const service = createWorkoutService({ connection: db, now: clock.now, newId: counterIds(), offsetAt: utcOffset, recordMetric: async () => {}, healthWorkouts: async () => [] });
    const running = await service.startSession(starterSessionTemplate.id);
    await db.transaction((tx) => applyPlanChangeIn(tx, 1, clock.now()));
    // A session in progress never changes (PLAN-7).
    expect((await service.readSession(running.id)).session).toMatchObject({ deload: false, prescription: { exercises: starterSessionTemplate.exercises } });
    const recommended = async (id: string) => (await service.readSession(id)).exercises.map(({ progression }) => progression.recommendedSets);
    const before = await recommended(running.id);
    await service.deleteSession(running.id);
    for (let index = 0; index < 4; index++) {
      clock.advance(day);
      const { id, deload, prescription } = await service.startSession(starterSessionTemplate.id);
      expect([deload, prescription.exercises.map((exercise) => exercise.workingSets)]).toEqual([true, [2, 2, 2, 2, 1]]);
      const first = (await service.readSession(id)).exercises[0];
      await service.logSet({ sessionId: id, templateExerciseId: first.templateExercise.id, loadKg: first.progression.recommendedSets![0].loadKg, reps: 10, durationMs: 1 });
      await service.finishSession(id);
    }
    clock.advance(day);
    const next = await service.startSession(starterSessionTemplate.id);
    expect([next.deload, await recommended(next.id)]).toEqual([false, before]);
    // Ended: Revert is gone although 7 days haven't passed.
    await expect(db.transaction((tx) => revertPlanChangeIn(tx, 1, clock.now()))).rejects.toMatchObject({ code: 'notRevertible' });
  });

  test('ends on time when a completed session of it can’t be read any more', async () => {
    await review.runIfDue(now);
    await db.transaction((tx) => applyPlanChangeIn(tx, 1, now + minute));
    const clock = fakeClock(now + minute);
    const service = createWorkoutService({ connection: db, now: clock.now, newId: counterIds(), offsetAt: utcOffset, recordMetric: async () => {}, healthWorkouts: async () => [] });
    const deloads: boolean[] = [];
    for (let index = 0; index < 5; index++) {
      clock.advance(day);
      const { id, deload, prescription } = await service.startSession(starterSessionTemplate.id);
      deloads.push(deload);
      await service.logSet({ sessionId: id, templateExerciseId: prescription.exercises[0].id, loadKg: 40, reps: 8, durationMs: 1 });
      await service.finishSession(id);
      if (index < 2) await damageSession(id);
      // Its start may be the damaged value; its end still places it in this Deload.
      if (index === 1) await db.run('UPDATE workout_session SET started_at = -1 WHERE id = ?', [id]);
    }
    expect(deloads).toEqual([true, true, true, true, false]);
  });

  test('Revert ends it early and the next session is a normal one', async () => {
    await review.runIfDue(now);
    await db.transaction((tx) => applyPlanChangeIn(tx, 1, now + minute));
    await db.transaction((tx) => revertPlanChangeIn(tx, 1, now + day));
    const service = createWorkoutService({ connection: db, now: () => now + 2 * day, newId: counterIds(), offsetAt: utcOffset, recordMetric: async () => {}, healthWorkouts: async () => [] });
    expect(await service.startSession(starterSessionTemplate.id)).toMatchObject({ deload: false });
    expect((await createPlanRepository(db).listVersions()).rows[0]).toMatchObject({ source: 'Revert', sourceRef: 1, snapshot: { deload: null } });
  });

  const middle = `s-${monday(2) + 3 * day}`;
  const evaluateDeloadNow = () => db.transaction((tx) => review.kinds[0].evaluate(tx, now));

  test.each([
    ['a whole workout', 'unreadableWorkouts', () => damageSession(middle)],
    ['a workout’s sets', 'unreadableWorkouts', () => damageSets(middle)],
    ['one set of each exercise', 'tooFewStalls', () => db.run("UPDATE set_entry SET exercise_id = '' WHERE session_id = ? AND set_index = 0", [middle])],
    ['a set that lost its exercise', 'unreadableWorkouts', () => db.run("UPDATE set_entry SET template_exercise_id = '' WHERE id = (SELECT min(id) FROM set_entry WHERE session_id = ?)", [middle])],
  ])('no Stall is read across %s that can’t be read, and the review is recorded', async (_, reason, damage) => {
    // Three flat sessions are left without the damaged one: in a row only if it is ignored.
    await flat(monday(1) + 4 * day);
    await damage();
    await review.runIfDue(now);
    expect(await outcomeOf('deload')).toEqual([{ kind: 'deload', outcome: 'noFire', reason }]);
    expect((await planExportSection.read(db)).records).not.toContainEqual(expect.objectContaining({ kind: 'planChange', changeKind: 'deload' }));
    expect(await reviews()).toHaveLength(1);
  });

  test('exercises whose history got shorter by the damage still count against a Deload', async () => {
    // Without them the one exercise left would be all of those with enough history, and stalled.
    for (const { id } of starterSessionTemplate.exercises.slice(1)) await damageSets(`s-${monday(1) + 3 * day}`, id);
    expect(await evaluateDeloadNow()).toEqual({ status: 'noFire', reason: 'unreadableWorkouts' });
  });

  test('Stalls that hold without the damaged workout still propose, and say what was left out', async () => {
    await gaining(monday(3) + day, 0);
    await damageSession(`s-${monday(3) + day}`);
    await review.runIfDue(now);
    const { snapshot } = await change(1);
    expect(snapshot).toMatchObject({ stalledCount: 5, eligibleCount: 5, unreadable: 1 });
    expect(review.kinds[0].snapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  test('extreme Health Signals change nothing but the labelled context (TRN-11)', async () => {
    const evaluate = async () => {
      const result = await db.transaction((tx) => Promise.all(review.kinds.map((kind) => kind.evaluate(tx, now))));
      return result.map((evaluation) => (evaluation.status === 'candidate'
        ? { ...evaluation.candidate, snapshot: { ...(evaluation.candidate.snapshot as object), health: undefined } } : evaluation));
    };
    const without = await evaluate();
    let row = 0;
    for (let index = 0; index < 28; index++) {
      const at = now - index * day - 60 * minute;
      for (const [type, value, unit] of [['hrv', 1, 'ms'], ['restingHeartRate', 220, 'bpm']] as const) {
        const id = `00000000-0000-4000-8000-${String(++row).padStart(12, '0')}`;
        await db.run(`INSERT INTO health_sample (id, hk_uuid, type, start_ms, end_ms, value, unit, source_bundle_id, source_name, device_present, user_entered)
VALUES (?, ?, ?, ?, ?, ?, ?, 'watch', 'Watch', 0, 0)`, [id, id, type, at, at, value, unit]);
      }
    }
    expect(await evaluate()).toEqual(without);
    await review.runIfDue(now);
    // The extremes did reach the snapshot, as context only.
    expect(await change(1)).toMatchObject({ snapshot: { health: { label: 'not used in the decision', hrv: { last7: { known: true, value: 1 } } } } });
  });
});

test('an Evidence Snapshot survives deleting the sessions it cites (PLAN-11)', async () => {
  await gainingWeeks(2);
  await review.runIfDue(now);
  const before = (await change(1)).snapshot;
  const repository = createWorkoutRepository(db);
  for (const { id } of (await repository.listSessions()).rows) await repository.deleteSession(id);
  expect((await change(1)).snapshot).toEqual(before);
});
