import { at, setNow, today } from '../coach.test-clock';
import { getConfirmedFoodItems } from '@/features/food';
import { seedFoodEntries } from '@/features/food/verification';
import { createHealthRepository } from '@/features/health/verification';
import { createNutritionScenarios } from '@/features/nutrition/verification';
import { planStore } from '@/features/plan';
import { runOpenReviews } from '@/features/reviews';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import type { Citation } from '../coach.schemas';
import { openCoachRecord, seedCoachSession } from '../coach.test-kit';
import { missingMeals, missingSessions, parseSourceTarget, readCitedSource } from './coach-sources';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const now = at(today), yesterday = '2026-12-09';
let db: SqlExecutor;
beforeEach(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  setNow(now);
  db = await openCoachRecord(at('2026-11-01'));
  jest.mocked(requireRecord).mockReturnValue(db);
});
afterEach(async () => { await db.close(); jest.restoreAllMocks(); });

const cite = (kind: Citation['kind'], id: string, day: string | null = null): Citation => ({ kind, id, day, label: id });
const values = async (kind: Citation['kind'], id: string, day: string | null = null) => {
  const source = await readCitedSource(cite(kind, id, day), now);
  return source && { title: source.title, ...Object.fromEntries(source.rows.map((row) => [row.label, row.value])) };
};
const seedMeal = async (day: string, clock: string, name: string) => {
  await db.transaction((tx) => seedFoodEntries(tx, [{ mealTime: at(day, clock), name, kcal: 412.4, proteinG: 0 }]));
  return (await getConfirmedFoodItems({ from: day, to: day })).find((item) => item.name === name)!;
};
const weighIn = (index: number, startMs: number, value: number) => createHealthRepository(db).upsertSamples([{
  uuid: `10000000-0000-4000-8000-00000000000${index}`, type: 'bodyMass', unit: 'kg', value, startMs, endMs: startMs, userEntered: false,
  source: { bundleId: 'scale', name: 'Scale' }, sourceRevision: {}, device: null,
}]);

test('a cited day shows its own 04:00-bounded values, unmoved by what was recorded after it', async () => {
  await weighIn(1, at(yesterday, '07:00'), 80);
  await weighIn(2, at(today, '04:00'), 90);
  await seedMeal(today, '03:59', 'Late supper'); // Belongs to yesterday.
  await seedMeal(today, '04:00', 'Oats');
  await seedCoachSession(db, 'night', at(today, '03:59'));
  await seedCoachSession(db, 'morning', at(today, '04:00'));
  expect(await values('day', yesterday, yesterday)).toMatchObject({
    title: 'Wed 9 Dec', Weight: '80 kg', 'Trend Weight': '80 kg', Sleep: 'unknown', HRV: 'unknown (usual unknown)', Energy: '≥ 412 kcal', Carbs: 'unknown', 'Completed sessions': '1',
  });
  expect(await values('day', today, today)).toMatchObject({ Weight: '90 kg', 'Trend Weight': '85 kg', 'Logged Day': 'unknown', 'Completed sessions': '1' });
});

test('a cited day with nothing recorded is unknown, not zero', async () => {
  expect(await values('day', yesterday, yesterday)).toMatchObject({ Weight: 'unknown', Energy: 'unknown', Protein: 'unknown', 'Logged Day': 'unknown', 'Completed sessions': '0' });
});

test('a cited day with an unreadable session opens with an unknown count, not as a day without training', async () => {
  await weighIn(1, at(yesterday, '07:00'), 80);
  await seedCoachSession(db, 'broken', at(yesterday));
  await db.run("UPDATE workout_session SET prescription_json = '{}'");
  expect(await values('day', yesterday, yesterday)).toMatchObject({ Weight: '80 kg', 'Completed sessions': 'unknown' });
  expect(await values('day', today, today)).toMatchObject({ 'Completed sessions': '0' });
});

test('a cited meal shows its confirmed portion, with an unknown macro apart from a real zero', async () => {
  const { itemId } = await seedMeal(yesterday, '13:00', 'Curry');
  expect(await values('meal', itemId, yesterday)).toEqual({
    title: 'Curry', Meal: 'Lunch, Wed 9 Dec', Portion: '1 plate', Energy: '412 kcal', Protein: '0 g', Carbs: '—', Fat: '—',
  });
});

test('a meal moved to another day still opens; only a deleted one is gone', async () => {
  const moved = await seedMeal(yesterday, '13:00', 'Moved'), kept = await seedMeal(yesterday, '14:00', 'Kept'), gone = await seedMeal(yesterday, '15:00', 'Gone');
  await db.run('UPDATE food_entry SET day = ?, meal_time = ? WHERE id = ?', ['2026-12-01', at('2026-12-01', '13:00'), moved.entryId]);
  await db.run('DELETE FROM food_entry WHERE id = ?', [gone.entryId]);
  const citations = [moved, kept, gone].map(({ itemId }) => cite('meal', itemId, yesterday));
  expect(await missingMeals([...citations, cite('session', 'not-a-meal')])).toEqual([`meal:${gone.itemId}`]);
  expect(await values('meal', moved.itemId, yesterday)).toMatchObject({ title: 'Moved', Meal: 'Lunch, Tue 1 Dec' });
  expect(await values('meal', gone.itemId, yesterday)).toBeNull();
});

test('only sessions that were deleted are missing', async () => {
  await seedCoachSession(db, 'kept', at(yesterday));
  expect(await missingSessions([cite('session', 'kept'), cite('session', 'gone'), cite('meal', 'gone', yesterday)])).toEqual(['session:gone']);
  // It opens its own summary screen, so it has no cited values here.
  expect(await values('session', 'kept')).toBeNull();
});

test('a cited Plan Version keeps its own values after the plan moves on', async () => {
  await planStore.appendVersion('Your edit', { kcalTarget: 2400, goal: 'maintenance', ratePreset: null });
  expect(await values('plan', '1')).toEqual({ title: 'Plan v1', Goal: 'Fat Loss', 'Rate per week': '-0.5%', 'kcal target': '2,250 kcal', 'Protein floor': '144 g', 'Weekly sessions': '3' });
  expect(await values('plan', '2')).toMatchObject({ title: 'Plan v2', Goal: 'Maintenance', 'kcal target': '2,400 kcal' });
  for (const id of ['3', 'latest']) expect(await values('plan', id)).toBeNull();
});

test('a cited Plan Change and nutrition review come from the real review', async () => {
  await db.transaction((tx) => createNutritionScenarios(seedFoodEntries).find(({ id }) => id === 'nutrition-kcal-decrease')!.load(tx, now));
  await runOpenReviews(now);
  const change = await values('planChange', '1');
  expect(change).toMatchObject({ title: 'Plan Change #1', Before: expect.stringContaining('2,250'), After: expect.stringContaining('2,050') });
  expect(Object.values(change!)).toContain('Waiting for your decision');
  for (const id of ['2', 'x']) expect(await values('planChange', id)).toBeNull();
  // Steady at 80 kg on 2,300 kcal a day: the estimate is the intake.
  expect(await values('nutrition', today, today)).toMatchObject({
    title: 'Nutrition review', 'Expenditure Estimate': '2,300 kcal', Adherence: expect.stringContaining('over 21 Logged Days'), 'Last review': expect.stringContaining('Proposed 2,250 → 2,050 kcal'),
  });
});

test('a nutrition source needs a real day', () => {
  for (const params of [{ id: 'x' }, { id: 'x', day: today }, { id: today }]) expect(parseSourceTarget({ kind: 'nutrition', ...params })).toBeNull();
  expect(parseSourceTarget({ kind: 'nutrition', id: today, day: today })).toEqual({ kind: 'nutrition', id: today, day: today });
});
