import '@/lib/utils/testing/late-date-now';
import { createElement, type PropsWithChildren } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createPlanRepository } from '@/features/plan';
import { starterTrainingProgram } from '@/features/workouts';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { queryClient } from '@/lib/query/client';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { useVerificationScenarios } from './useVerificationScenarios';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));
// Jest runs as the owner variant, where the gate is closed.
jest.mock('../verification.gate', () => ({ verificationLoader: jest.requireActual('../services/verification-loader') }));
const now = new Date(2026, 10, 11, 13).getTime();
const defaults = queryClient.getDefaultOptions();
let db: SqlExecutor;
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client: queryClient }, children);
const sessions = async () => (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM workout_session'))!.n;
/** Settings with one screen underneath that counts sessions. */
const useScreens = () => ({ scenarios: useVerificationScenarios()!, count: useQuery({ queryKey: ['sessions'], queryFn: sessions }).data });

beforeEach(async () => {
  jest.useFakeTimers({ now });
  jest.spyOn(console, 'info').mockImplementation(() => {});
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, gcTime: Infinity }, mutations: { ...defaults.mutations, gcTime: Infinity } });
  db = nodeExecutor();
  jest.mocked(requireRecord).mockReturnValue(db);
  await migrateRecord(db, async () => {});
  useRecordLifecycle.setState({ phase: 'ready' });
  await createPlanRepository(db).insertInitial({
    goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2250, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
    weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
  }, now);
});
afterEach(async () => {
  await cleanup();
  queryClient.clear();
  queryClient.setDefaultOptions(defaults);
  useRecordLifecycle.setState({ phase: 'ready' });
  await db.close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('a loaded scenario is marked and reaches every open screen; a second one is refused and adds nothing (§10b)', async () => {
  const { result } = await renderHook(useScreens, { wrapper });
  await waitFor(() => expect(result.current.count).toBe(0));
  await act(async () => { result.current.scenarios.load('frequency-down'); });
  await waitFor(() => expect(result.current.scenarios).toMatchObject({ loadedId: 'frequency-down', busy: false, errorText: undefined }));
  const loaded = await sessions();
  expect(loaded).toBeGreaterThan(0);
  expect(result.current.count).toBe(loaded);
  await act(async () => { result.current.scenarios.load('frequency-up'); });
  await waitFor(() => expect(result.current.scenarios).toMatchObject({
    loadedId: null, errorText: 'Not loaded. Scenarios need a newly set up record: delete all data, set up again, then load one.',
  }));
  expect(await sessions()).toBe(loaded);
});

test('a load that fails halfway changes nothing, says so, and works on the next try', async () => {
  const { result } = await renderHook(useScreens, { wrapper });
  // The sessions go in first; the refusal comes with their sets.
  await db.exec("CREATE TRIGGER refuse BEFORE INSERT ON set_entry BEGIN SELECT RAISE(ABORT, 'refused'); END");
  await act(async () => { result.current.scenarios.load('frequency-down'); });
  await waitFor(() => expect(result.current.scenarios).toMatchObject({ loadedId: null, errorText: 'Not loaded. Nothing was changed.' }));
  expect(await sessions()).toBe(0);
  await db.exec('DROP TRIGGER refuse');
  await act(async () => { result.current.scenarios.load('frequency-down'); });
  await waitFor(() => expect(result.current.scenarios).toMatchObject({ loadedId: 'frequency-down', errorText: undefined }));
});

test('nothing is loaded while the record is being erased', async () => {
  useRecordLifecycle.setState({ phase: 'erasing' });
  const { result } = await renderHook(useScreens, { wrapper });
  await act(async () => { result.current.scenarios.load('frequency-down'); });
  await waitFor(() => expect(result.current.scenarios.errorText).toBe('Not loaded. Nothing was changed.'));
  expect(await sessions()).toBe(0);
});
