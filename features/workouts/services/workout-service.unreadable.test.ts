import type { SqlExecutor } from '@/lib/persistence';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { counterIds, day, fakeClock, minute, openTestRecord, utcOffset } from './service-test-kit';
import { createWorkoutRepository } from './workout-repository';
import { createWorkoutService, type WorkoutService } from './workout-service';

// A stored set or workout that can't be read (DATA-6) is unknown, never "not logged": progression doesn't judge it (TRN-6).
jest.mock('@/features/health', () => ({ getHealthWorkouts: jest.fn() }));
jest.mock('@/lib/logger');

const squat = 'full-body-back-squat';
const bench = 'full-body-bench-press';
let db: SqlExecutor;
let clock: ReturnType<typeof fakeClock>;
let svc: WorkoutService;
beforeEach(async () => {
  db = await openTestRecord(); clock = fakeClock();
  svc = createWorkoutService({ connection: db, now: clock.now, newId: counterIds(), offsetAt: utcOffset, healthWorkouts: async () => [], recordMetric: async () => {} });
});
afterEach(async () => { await db.close(); useRecordLifecycle.setState({ phase: 'ready' }); });

type Sets = [number, number][];
const three = (loadKg: number, reps: number): Sets => [[loadKg, reps], [loadKg, reps], [loadKg, reps]];
/** A finished session of these sets, then a day passes. */
async function session(squats: Sets, options: { benches?: Sets; deload?: boolean } = {}) {
  const { id } = await svc.startSession('full-body', { deload: options.deload });
  const sets: string[] = [];
  for (const [templateExerciseId, logged] of [[squat, squats], [bench, options.benches ?? []]] as const) {
    for (const [loadKg, reps] of logged) {
      clock.advance(minute);
      sets.push((await svc.logSet({ sessionId: id, templateExerciseId, loadKg, reps, durationMs: 1 })).set.id);
    }
  }
  clock.advance(minute);
  await svc.finishSession(id);
  clock.advance(day);
  return { id, sets };
}
const damageSet = (id: string) => db.run("UPDATE set_entry SET exercise_id = '' WHERE id = ?", [id]);
const damageSession = (id: string) => db.run("UPDATE workout_session SET prescription_json = '{}' WHERE id = ?", [id]);
const damages: [string, (target: { id: string; sets: string[] }) => Promise<void>][] = [
  ['an unreadable set', ({ sets }) => damageSet(sets[0])],
  ['a set that lost its exercise', ({ sets }) => db.run("UPDATE set_entry SET template_exercise_id = '' WHERE id = ?", [sets[0]])],
  ['a wholly unreadable row', ({ id }) => damageSession(id)],
];

/** What the next session would recommend; it is not kept. */
async function next(templateExerciseId = squat) {
  const { id } = await svc.startSession('full-body');
  const found = (await svc.readSession(id)).exercises.find(({ templateExercise }) => templateExercise.id === templateExerciseId)!;
  await svc.deleteSession(id);
  return { sets: found.progression.recommendedSets?.map(({ loadKg, reps }) => [loadKg, reps]), reset: found.progression.loadReset?.reasonLine };
}
const cached = async (templateExerciseId = squat) => (await createWorkoutRepository(db).getProgression(templateExerciseId))!;
const completed = async (id: string) => (await createWorkoutRepository(db).getSession(id))?.completed;

describe.each(damages)('a finished session with %s', (_, damage) => {
  test('leaves the recommendation of the last readable one, on the screen and in the cache', async () => {
    const first = await session(three(80, 8));
    // Without its first set, the light fourth one would count as a Failed Set.
    await damage(await session([...three(80, 10), [80, 4]]));
    expect(await next()).toEqual({ sets: three(80, 9), reset: undefined });
    await svc.editSet({ setId: first.sets[0], reps: 7 });
    expect((await cached()).recommendedSets.map(({ loadKg, reps }) => [loadKg, reps])).toEqual([[80, 8], [80, 9], [80, 9]]);
    expect(await cached()).toMatchObject({ sourceSessionIds: [first.id], stallCounters: { failedSessionStreak: 0, noRepGainStreak: 0 } });
  });

  test('separates the failures around it; two in a row after it still reset the load', async () => {
    await session(three(80, 5));
    await damage(await session([...three(80, 8), [80, 4]]));
    await session(three(80, 5));
    expect(await next()).toEqual({ sets: three(80, 6), reset: undefined });
    expect((await cached()).stallCounters).toEqual({ failedSessionStreak: 1, noRepGainStreak: 1 });
    await session(three(80, 5));
    expect(await next()).toEqual({ sets: three(70, 6), reset: 'Reset after 2 sessions under 6 reps' });
  });

  test('may have changed the load, so the next one is judged from the load it was done at', async () => {
    await session(three(80, 5));
    // It reset the load to 70 when it was done, and was damaged later.
    await damage(await session(three(80, 5)));
    await session(three(70, 7));
    expect((await next()).sets).toEqual(three(70, 8));
  });
});

test('only the exercise of the unreadable set is left unjudged, and its summary has no next time for it', async () => {
  await session(three(80, 8), { benches: three(60, 8) });
  const { id, sets } = await session(three(80, 9), { benches: three(60, 10) });
  await damageSet(sets[0]);
  expect((await svc.readSummary(id)).nextTimeLine).toBe('Bench Press moves to 62.5 × 6');
  expect([(await next()).sets, (await next(bench)).sets]).toEqual([three(80, 9), three(62.5, 6)]);
  // The one after it is no first session.
  expect((await svc.readSummary((await session(three(80, 8))).id)).nextTimeLine).toBe('Back Squat repeats 80 kg');
});

test('a wholly unreadable Deload session is outside progression like any other: the failures around it are in a row', async () => {
  await session(three(80, 5));
  await damageSession((await session(three(80, 5), { deload: true })).id);
  await session(three(80, 5));
  expect((await next()).reset).toBe('Reset after 2 sessions under 6 reps');
});

describe('completed (TRN-2)', () => {
  test('a finished session stays completed while an unreadable working set is left in it', async () => {
    const { id, sets } = await session([[80, 8], [80, 8]]);
    await damageSet(sets[0]);
    await svc.deleteSet(sets[1]);
    expect(await completed(id)).toBe(true);
    expect((await svc.readOverview()).unreadable.emptiedThisWeek).toBe(1);
  });

  test('an unreadable warmup is no working set', async () => {
    const { id, sets } = await session([[40, 8], [80, 8]]);
    await svc.editSet({ setId: sets[0], type: 'warmup' });
    await damageSet(sets[0]);
    await svc.deleteSet(sets[1]);
    expect(await completed(id)).toBe(false);
  });
});

test('damage in the session being done blocks nothing, and the session still counts when finished', async () => {
  await session(three(80, 8));
  const { id } = await svc.startSession('full-body');
  const log = () => svc.logSet({ sessionId: id, templateExerciseId: squat, loadKg: 80, reps: 9, durationMs: 1 });
  await damageSet((await log()).set.id);
  expect((await svc.readSession(id)).exercises[0]).toMatchObject({ sets: [], progression: { recommendedSets: three(80, 9).map(([loadKg, reps]) => ({ loadKg, reps })) } });
  await svc.deleteSet((await log()).set.id);
  expect(await svc.finishSession(id)).toMatchObject({ completed: true });
  expect((await next()).sets).toEqual(three(80, 9));
});

test('opening a session or its summary reads the sets once', async () => {
  const { id } = await session(three(80, 8));
  const reads = jest.spyOn(db, 'getAll');
  for (const read of [svc.readSession, svc.readSummary]) {
    reads.mockClear();
    await read(id);
    expect(reads.mock.calls.filter(([sql]) => sql.includes('FROM set_entry'))).toHaveLength(1);
  }
});

test('deleting a session and undoing it brings back its unreadable sets as they were stored', async () => {
  const { id, sets } = await session(three(80, 8));
  await damageSet(sets[1]);
  const stored = () => db.getAll('SELECT * FROM set_entry WHERE session_id = ? ORDER BY id', [id]);
  const before = await stored();
  const { undo } = await svc.deleteSession(id);
  expect(await stored()).toEqual([]);
  await svc.undo(undo);
  expect(await stored()).toEqual(before);
  expect(await completed(id)).toBe(true);
});
