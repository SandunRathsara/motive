import '@/lib/utils/testing/late-date-now';
import { createElement, type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { foodKeys } from '@/features/food';
import { seedFoodEntries } from '@/features/food/verification';
import { createPlanRepository, createPlanStore, planKeys } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import { starterTrainingProgram } from '@/features/workouts';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { fixtureProfile } from '../nutrition.fixtures';
import { createNutritionScenarios } from '../verification';
import { useExpenditureDetail } from './useExpenditureDetail';

/** The hook on the real reads, food, plan and weight rows of a migrated record. */
jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const at = (day: number, hour: number) => new Date(2026, 10, day, hour).getTime();
const now = at(22, 12);
/** Only the date is fake. */
const realTimers = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
  'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;
let db: SqlExecutor;
let client: QueryClient;
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
const open = async () => (await renderHook(() => useExpenditureDetail(), { wrapper })).result;

beforeEach(async () => {
  jest.useFakeTimers({ now, advanceTimers: true, doNotFake: [...realTimers] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: Infinity } } });
  db = nodeExecutor();
  jest.mocked(requireRecord).mockReturnValue(db);
  await migrateRecord(db, async () => {});
  useRecordLifecycle.setState({ phase: 'ready' });
});
afterEach(async () => { await client.cancelQueries(); client.clear(); await db.close(); jest.useRealTimers(); });

/** Three weeks of 2,300 kcal days at a steady 80 kg, so the window's own estimate is 2,300 kcal. */
async function seed() {
  await createProfileRepository(db).insert({ ...fixtureProfile, weightOrigin: { kind: 'typed' }, createdAt: now });
  await createPlanRepository(db).insertStartingEstimate({ valueKcal: 2632.5, createdAt: now });
  await createPlanRepository(db).insertInitial({
    goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2_250, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
    weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
  }, now);
  const scenario = createNutritionScenarios(seedFoodEntries).find(({ id }) => id === 'nutrition-kcal-decrease');
  if (!scenario) throw new Error('missing scenario');
  await db.transaction((tx) => scenario.load(tx, now));
}

test('a known estimate comes from the logged days; a meal with unknown kcal takes its day out on the open screen', async () => {
  await seed();
  const result = await open();
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', content: { estimate: { known: true, valueText: '2,300 kcal per day' }, excluded: [] } }));

  await db.transaction((tx) => seedFoodEntries(tx, [{ mealTime: at(20, 13), name: 'Kola kanda', kcal: null, proteinG: null }]));
  await act(async () => { await client.invalidateQueries({ queryKey: foodKeys.all }); });
  await waitFor(() => expect(result.current.content?.excluded).toEqual(['1 day with an unknown kcal item']));
  // The unknown day is left out, not counted as a low one.
  expect(result.current.content?.estimate).toEqual({ known: true, valueText: '2,300 kcal per day' });
});

test('a meal at 04:00 is today’s, which is not counted yet; one at 03:59 is on yesterday’s closed day', async () => {
  // The clock stands still: two changes on one tick must both reach the open screen.
  jest.useFakeTimers({ now, doNotFake: [...realTimers] });
  await seed();
  const result = await open();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const unknownMeal = async (mealTime: number) => {
    await db.transaction((tx) => seedFoodEntries(tx, [{ mealTime, name: 'Kola kanda', kcal: null, proteinG: null }]));
    await act(async () => { await client.invalidateQueries({ queryKey: foodKeys.all }); });
    await waitFor(() => expect(client.isFetching()).toBe(0));
  };
  await unknownMeal(at(22, 4));
  expect(result.current.content?.excluded).toEqual([]);
  await unknownMeal(at(22, 4) - 60_000);
  await waitFor(() => expect(result.current.content?.excluded).toEqual(['1 day with an unknown kcal item']));
});

test('a new kcal target shows on the open screen', async () => {
  await seed();
  const result = await open();
  await waitFor(() => expect(result.current.content?.targetText).toContain('2,250 kcal'));
  await createPlanStore({ connection: db }).appendVersion('Your edit', { kcalTarget: 2_100, kcalOrigin: 'yourEdit' });
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await waitFor(() => expect(result.current.content?.targetText).toContain('2,100 kcal'));
});

test('too little evidence is Insufficient with its shortfall, never a guessed figure', async () => {
  await seed();
  await db.run('DELETE FROM food_entry');
  const result = await open();
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', content: { estimate: { known: false, shortfallText: '0 of 14 Logged Days' }, figures: [] } }));
});

test('a failed refresh hides the old figures, and Retry reads them again', async () => {
  await seed();
  const result = await open();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await db.run('ALTER TABLE nutrition_review RENAME TO nutrition_review_gone');
  await act(async () => { await client.invalidateQueries(); });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'error', content: null }));
  await db.run('ALTER TABLE nutrition_review_gone RENAME TO nutrition_review');
  await act(async () => { result.current.retry(); });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', content: { estimate: { known: true } } }));
});

test('without a readable plan it is an error, and Retry starts from the plan', async () => {
  const result = await open();
  await waitFor(() => expect(result.current).toMatchObject({ status: 'error', content: null }));
  await seed();
  await act(async () => { result.current.retry(); });
  await waitFor(() => expect(result.current.status).toBe('ready'));
});
