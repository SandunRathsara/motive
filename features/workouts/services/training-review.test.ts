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

test.each([
  ['session', 'UPDATE workout_session SET prescription_json = \'{}\' WHERE id = ?', (id: string) => id],
  ['set', 'UPDATE set_entry SET exercise_id = \'\' WHERE id = ?', (id: string) => `${id}-${starterSessionTemplate.exercises[0].id}-0`],
])('an unreadable %s is not a missed one: nothing is proposed from a count that leaves it out', async (_, damage, rowId) => {
  await gainingWeeks(2);
  await db.run(damage, [rowId(`s-${monday(1) + 60 * minute}`)]);
  await expect(review.runIfDue(now)).rejects.toMatchObject({ code: 'invalidRows' });
  expect(await change(1)).toBeUndefined();
  expect(await reviews()).toEqual([]);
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

  test('Revert ends it early and the next session is a normal one', async () => {
    await review.runIfDue(now);
    await db.transaction((tx) => applyPlanChangeIn(tx, 1, now + minute));
    await db.transaction((tx) => revertPlanChangeIn(tx, 1, now + day));
    const service = createWorkoutService({ connection: db, now: () => now + 2 * day, newId: counterIds(), offsetAt: utcOffset, recordMetric: async () => {}, healthWorkouts: async () => [] });
    expect(await service.startSession(starterSessionTemplate.id)).toMatchObject({ deload: false });
    expect((await createPlanRepository(db).listVersions()).rows[0]).toMatchObject({ source: 'Revert', sourceRef: 1, snapshot: { deload: null } });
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
