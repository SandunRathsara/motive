import { at, setNow, today } from '../coach.test-clock';
import { createHealthRepository } from '@/features/health/verification';
import { seedFoodEntries, foodVerificationScenarios } from '@/features/food/verification';
import { createNutritionScenarios } from '@/features/nutrition/verification';
import { runOpenReviews } from '@/features/reviews';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { assembleRequest } from '../coach.context';
import { openCoachRecord, seedCoachSession } from '../coach.test-kit';
import { coachVerificationScenarios } from '../verification';
import { readCoachSnapshot } from './coach-snapshot';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const now = at(today);
let db: SqlExecutor;
const use = (record: SqlExecutor) => { db = record; jest.mocked(requireRecord).mockReturnValue(db); };
const close = () => db.close();
beforeEach(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  setNow(now);
  use(await openCoachRecord(at('2026-11-01')));
});
afterEach(async () => { await close(); jest.restoreAllMocks(); });

/** What would leave the device for a question asked at `time`. */
async function sent(time = now, planChangeNumber: number | null = null) {
  setNow(time);
  const result = assembleRequest({ snapshot: await readCoachSnapshot(time, planChangeNumber), question: 'How am I doing?', turns: [] });
  if (!result.ok) throw new Error(result.reason);
  const { context } = result.request;
  return { body: result.body, context, day: (key: string) => context.days.find((entry) => entry.day === key) };
}
const meal = (day: string, clock: string, name: string, kcal = 500) => ({ mealTime: at(day, clock), name, kcal, proteinG: 30 });
const seedMeals = (...meals: ReturnType<typeof meal>[]) => db.transaction((tx) => seedFoodEntries(tx, meals));
const sample = (index: number, startMs: number, reading: object) => ({
  uuid: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`, startMs, endMs: startMs, userEntered: false,
  source: { bundleId: 'com.example.private-app', name: 'Private Source' }, sourceRevision: { version: '9.8.7', productType: 'Watch9,9' },
  device: { name: 'Private Watch', model: 'Watch' }, ...reading,
}) as Parameters<ReturnType<typeof createHealthRepository>['upsertSamples']>[0][number];

test('three weeks of record leave as the AI-1 aggregates and nothing that identifies a row, source or device', async () => {
  await db.transaction((tx) => createNutritionScenarios(seedFoodEntries).find(({ id }) => id === 'nutrition-kcal-decrease')!.load(tx, now));
  await db.transaction((tx) => coachVerificationScenarios.find(({ id }) => id === 'coach-recent-training')!.load(tx, now));
  await createHealthRepository(db).upsertSamples([sample(1, at(today, '07:10'), { type: 'hrv', value: 48.4, unit: 'ms' })]);
  await runOpenReviews(now);

  const { body, context, day } = await sent(now, 1);
  expect(context).toMatchObject({
    asOf: today,
    plan: { goal: 'fatLoss', ratePresetPctPerWeek: -0.5, kcalTarget: 2250, proteinFloorG: 144, weeklySessionTarget: 3, sessionsThisWeek: 1, ageYears: 35 },
    planChange: { number: 1, kind: 'kcal', state: 'proposed' },
    // Every seeded day is logged; today is still open. The scale reads 80 kg on each of the 22 days.
    coverage: { weight: { known: 22, of: 28 }, sleep: { known: 0, of: 28 }, hrv: { known: 1, of: 28 }, loggedDays: { known: 21, of: 28 } },
  });
  expect(context.planChange?.before).toContain('2,250');
  expect(context.planChange?.after).toContain('2,050');
  expect(day('2026-12-09')).toMatchObject({ kcal: 2300, proteinG: 140, carbsG: null, unknownFoodItems: 1, loggedDay: true, weightKg: 80, trendWeightKg: 80, completedSessions: 0 });
  expect(day('2026-12-08')).toMatchObject({ completedSessions: 1 });
  expect(day(today)).toMatchObject({ kcal: null, proteinG: null, loggedDay: null, sleepMin: null, hrvMs: 48, hrvBaselineMs: null, restingHrBpm: null });
  expect(context.food.map((item) => item.day)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
  expect(context.training.map(({ day: on, sets }) => [on, sets.map((set) => [set.loadKg, set.reps])])).toEqual([
    ['2026-12-06', [[60, 8], [60, 8], [60, 7]]], ['2026-12-08', [[60, 8], [60, 8], [60, 7]]],
  ]);

  const stored: string[] = [];
  for (const sql of [
    'SELECT id, entry_id AS other FROM food_item', 'SELECT id, template_id AS other FROM workout_session', 'SELECT id, template_exercise_id AS other FROM set_entry',
    'SELECT id, hk_uuid AS other FROM health_sample', 'SELECT source_bundle_id AS id, source_name AS other FROM health_sample',
  ]) for (const row of await db.getAll<{ id: string; other: string }>(sql)) stored.push(row.id, row.other);
  expect(stored.length).toBeGreaterThan(80);
  expect(stored.filter((value) => body.includes(value))).toEqual([]);
  for (const identifying of ['Private', 'Watch', '9.8.7', String(at(today, '07:10'))]) expect(body).not.toContain(identifying);
});

test('drafts, their Warning Signs and unmatched foods never read as known intake', async () => {
  await db.transaction((tx) => foodVerificationScenarios.find(({ id }) => id === 'food-review-states')!.load(tx, now));
  const { body, context, day } = await sent();
  // Yesterday's egg is only a draft, so the day is pending: neither logged nor "not logged".
  expect(day('2026-12-09')).toMatchObject({ loggedDay: null });
  expect(context.food.filter((item) => item.name === 'Egg')).toEqual([]);
  const unmatched = context.food.filter((item) => item.day === today && item.kcal === null);
  expect(unmatched).toHaveLength(1);
  expect(day(today)?.unknownFoodItems).toBe(1);
  expect(day(today)?.kcal).toBeGreaterThan(0);
  for (const text of ['chestPain', 'something unreadable', 'the usual', 'kola kanda and milk']) expect(body).not.toContain(text);
});

test('days turn at 04:00 for meals, sessions and the training week', async () => {
  await seedMeals(meal(today, '03:59', 'Late supper', 300), meal(today, '04:00', 'Early oats', 400));
  await seedCoachSession(db, 'before-week', at('2026-12-07', '03:59'));
  await seedCoachSession(db, 'first-of-week', at('2026-12-07', '04:00'));
  const { context, day } = await sent();
  expect([day('2026-12-09')?.kcal, day(today)?.kcal]).toEqual([300, 400]);
  expect(context.food.map((item) => [item.name, item.day])).toEqual([['Late supper', '2026-12-09'], ['Early oats', today]]);
  expect([day('2026-12-06')?.completedSessions, day('2026-12-07')?.completedSessions]).toEqual([1, 1]);
  expect(context.plan.sessionsThisWeek).toBe(1);
  // Half an hour before Monday turns, it is still Sunday of the week before.
  const sunday = await sent(at('2026-12-07', '03:59'));
  expect(sunday.context).toMatchObject({ asOf: '2026-12-06', plan: { sessionsThisWeek: 1 } });
});

test('28 days of figures and 7 days of items and sets, to the minute, at both ends of a day', async () => {
  for (const [id, day] of [['oldest', '2026-11-13'], ['too-old', '2026-11-12'], ['recent', '2026-12-04'], ['week-old', '2026-12-03']]) {
    await seedCoachSession(db, id, at(day, id.endsWith('old') ? '23:00' : '04:00'));
    await seedMeals(meal(day, id.endsWith('old') ? '23:00' : '04:00', id));
  }
  for (const time of [at(today, '04:00'), at('2026-12-11', '03:59')]) {
    const { context, day } = await sent(time);
    expect([context.days[0].day, context.days.at(-1)?.day, context.days.length]).toEqual(['2026-11-13', today, 28]);
    expect(day('2026-11-13')).toMatchObject({ completedSessions: 1, kcal: 500 });
    expect(day('2026-12-03')).toMatchObject({ completedSessions: 1, kcal: 500 });
    expect(context.food.map((item) => item.name)).toEqual(['recent']);
    expect(context.training.map((entry) => entry.day)).toEqual(['2026-12-04']);
  }
});

test('a deleted meal or session leaves no trace, and a running session is not a completed one', async () => {
  await seedMeals(meal(today, '08:00', 'Oats'));
  await seedCoachSession(db, 'gone', at('2026-12-09'));
  await seedCoachSession(db, 'running', at(today, '11:00'), 'active');
  await db.exec('DELETE FROM food_entry');
  await db.exec("DELETE FROM set_entry WHERE session_id = 'gone'; DELETE FROM workout_session WHERE id = 'gone'");
  const { context, day } = await sent();
  expect(context.food).toEqual([]);
  expect(day(today)).toMatchObject({ kcal: null, completedSessions: 0 });
  expect(day('2026-12-09')).toMatchObject({ completedSessions: 0 });
  expect(context.plan.sessionsThisWeek).toBe(0);
  expect(context.training.map((entry) => entry.sets)).toEqual([[{ type: 'working', loadKg: 62.5, reps: 8 }]]);
});

test('an unreadable meal makes its day a partial total, never a smaller complete one', async () => {
  await seedMeals(meal('2026-12-09', '08:00', 'Oats', 400), meal('2026-12-09', '13:00', 'Curry', 700));
  await db.run("UPDATE food_entry SET text = '' WHERE text = 'Curry'");
  const { context, day } = await sent();
  // The largest count of any nutrient: both meals' carbs are unknown.
  expect(day('2026-12-09')).toMatchObject({ kcal: 400, unknownFoodItems: 2 });
  expect(context.food.map((item) => item.name)).toEqual(['Oats']);
});

test('an unreadable session doesn’t stop the request: its day and week are unknown, never a day without training', async () => {
  for (const [id, day] of [['broken', '2026-12-09'], ['same-day', '2026-12-09'], ['fine', '2026-12-08']]) await seedCoachSession(db, id, at(day));
  await db.run("UPDATE workout_session SET prescription_json = '{}' WHERE id = 'broken'");
  const { context, day } = await sent();
  expect(day('2026-12-09')).toMatchObject({ completedSessions: null });
  expect([day('2026-12-08')?.completedSessions, day(today)?.completedSessions]).toEqual([1, 0]);
  expect(context.plan.sessionsThisWeek).toBeNull();
  expect(context.unreadable).toEqual({ sessions: 1, sets: 0 });
  // The readable sessions still go out with their sets.
  expect(context.training.map((entry) => entry.day)).toEqual(['2026-12-08', '2026-12-09']);

  const move = (to: string) => db.run("UPDATE workout_session SET started_at = ?, ended_at = ? WHERE id = 'broken'", [at(to, '23:00'), at(to, '23:30')]);
  // In an earlier week, this week's count is known again.
  await move('2026-12-06');
  const earlier = await sent();
  expect(earlier.context).toMatchObject({ plan: { sessionsThisWeek: 2 }, unreadable: { sessions: 1, sets: 0 } });
  expect(earlier.day('2026-12-06')).toMatchObject({ completedSessions: null });
  // Out of the 28 days, it no longer matters.
  await move('2026-11-12');
  const outside = await sent();
  expect(outside.context.unreadable).toEqual({ sessions: 0, sets: 0 });
  expect(outside.context.days.filter(({ completedSessions }) => completedSessions === null)).toEqual([]);
});

test('an unreadable set of the 7 days is reported, and its session still counts', async () => {
  for (const [id, day] of [['recent', '2026-12-04'], ['older', '2026-12-03']]) {
    await seedCoachSession(db, id, at(day));
    await db.run('UPDATE set_entry SET exercise_id = ? WHERE session_id = ?', ['', id]);
  }
  const { context, day } = await sent();
  expect(context.unreadable).toEqual({ sessions: 0, sets: 1 });
  expect([day('2026-12-03')?.completedSessions, day('2026-12-04')?.completedSessions]).toEqual([1, 1]);
  expect(context.training).toEqual([]);
});

test('an unreadable workout that was never finished counts nowhere', async () => {
  await seedCoachSession(db, 'running', at(today, '11:00'), 'active');
  await db.run("UPDATE workout_session SET prescription_json = '{}'");
  const { context, day } = await sent();
  expect(context).toMatchObject({ plan: { sessionsThisWeek: 0 }, unreadable: { sessions: 0, sets: 0 } });
  expect(day(today)).toMatchObject({ completedSessions: 0 });
});

test('right after onboarding every figure is unknown, not zero', async () => {
  const { context } = await sent();
  for (const entry of context.days) {
    expect(entry).toEqual({
      ref: entry.ref, day: entry.day, weightKg: null, trendWeightKg: null, sleepMin: null, hrvMs: null, hrvBaselineMs: null, restingHrBpm: null, restingHrBaselineBpm: null,
      kcal: null, proteinG: null, carbsG: null, fatG: null, unknownFoodItems: 0, loggedDay: null, completedSessions: 0,
    });
  }
  expect(context.nutrition).toMatchObject({ expenditureKcal: null, insufficient: expect.stringContaining('0 of 14 Logged Days'), adherence: null, lastReview: null });
  expect(context).toMatchObject({ food: [], training: [], planChange: null });
});

test('the age is the one at the time asked', async () => {
  setNow(at('2028-01-01'));
  await expect(readCoachSnapshot(now, null)).resolves.toMatchObject({ ageYears: 35 });
});

test('without a plan, or with a Plan Change that can’t be read, nothing is assembled', async () => {
  await expect(readCoachSnapshot(now, 7)).rejects.toMatchObject({ code: 'readFailed' });
  await db.run("UPDATE plan_version SET snapshot_json = '{}'");
  await expect(readCoachSnapshot(now, null)).rejects.toThrow();
  await close();
  use(await openCoachRecord(null));
  await expect(readCoachSnapshot(now, null)).rejects.toThrow();
});
