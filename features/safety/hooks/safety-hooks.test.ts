import { createElement, type PropsWithChildren } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { createHealthSync, healthEraseParticipant, setActiveHealthSync, type HealthSync } from '@/features/health';
import { createHealthRepository } from '@/features/health/verification';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { queryClient } from '@/lib/query/client';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { weightSeed, weightSeedUuids } from '../safety.seed';
import { safetyEraseParticipant } from '../services/erase-participant';
import { safetyService } from '../services/safety-service';
import { evaluateWeightChange, weightWatchIdle, weightWatchSettled } from '../services/weight-watch';
import { useDataCards } from './useDataCards';
import { useWeightChangeWatch } from './useWeightChangeWatch';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));
const now = Date.parse('2026-12-23T12:00:00Z');
const defaults = queryClient.getDefaultOptions();
type Adapter = Parameters<typeof createHealthSync>[0]['adapter'];
let db: SqlExecutor;
let sync: HealthSync;
let page: Awaited<ReturnType<Adapter['anchoredFetch']>>;
const emptyPage = { samples: [], deletedUuids: [], anchor: 'end', hasMore: false };
const adapter: Adapter = {
  isAvailable: async () => true, requestReadAuthorization: async () => {}, requestStatus: async () => 'unnecessary',
  anchoredFetch: async (type) => type === 'bodyMass' ? page : emptyPage,
};
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client: queryClient }, children);
const useToday = () => { useWeightChangeWatch(true); return useDataCards(); };
const seed = (currentKg: number, weighInDays?: number) => createHealthRepository(db).upsertSamples(weightSeed(now, { currentKg, weighInDays }));

beforeEach(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(0);
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, gcTime: Infinity }, mutations: { ...defaults.mutations, gcTime: Infinity } });
  useRecordLifecycle.setState({ phase: 'ready' });
  db = nodeExecutor();
  await migrateRecord(db, async () => {});
  jest.mocked(requireRecord).mockReturnValue(db as never);
  page = emptyPage;
  sync = createHealthSync({ adapter, connection: db, now: () => now });
  setActiveHealthSync(sync);
});
afterEach(async () => {
  await cleanup();
  await weightWatchSettled();
  await healthEraseParticipant.reset();
  queryClient.clear();
  queryClient.setDefaultOptions(defaults);
  await db.close();
  useRecordLifecycle.setState({ phase: 'ready' });
  jest.restoreAllMocks();
});

test('cached weights raise the card on open; a Health deletion of those weigh-ins removes it', async () => {
  await seed(76.8);
  const { result } = await renderHook(useToday, { wrapper });
  await waitFor(() => expect(result.current.cards).toHaveLength(1));
  expect(result.current.cards[0].card.text).toContain('3.2 kg (4.0%)');
  page = { ...emptyPage, deletedUuids: [...weightSeedUuids] };
  await act(async () => { await sync.sync('refresh'); await weightWatchSettled(); });
  await waitFor(() => expect(result.current.cards).toEqual([]));
});

test('imported weigh-ins raise the card, and deleting the signal history clears it (SIG-12)', async () => {
  const { result } = await renderHook(useToday, { wrapper });
  page = { ...emptyPage, samples: weightSeed(now, { currentKg: 83.2 }) };
  await act(async () => { await sync.sync('refresh'); await weightWatchSettled(); });
  await waitFor(() => expect(result.current.cards).toHaveLength(1));
  await act(async () => { await sync.deleteHistory('bodyMass'); await weightWatchSettled(); });
  await waitFor(() => expect(result.current.cards).toEqual([]));
});

test('five weigh-ins and missing history never raise a card', async () => {
  await evaluateWeightChange(sync);
  await seed(76.8, 5);
  await evaluateWeightChange(sync);
  expect(await safetyService.openDataCards()).toEqual([]);
});

test('Dismiss hides the card only once it is saved, and says when it could not be', async () => {
  await seed(76.8);
  await evaluateWeightChange(sync);
  const { result } = await renderHook(() => useDataCards(), { wrapper });
  await waitFor(() => expect(result.current.cards).toHaveLength(1));
  const { episodeId } = result.current.cards[0];
  useRecordLifecycle.setState({ phase: 'erasing' });
  await act(async () => { result.current.dismiss(episodeId); });
  await waitFor(() => expect(result.current.errorText).toBe("Couldn't dismiss this card. Try again."));
  expect(result.current.cards).toHaveLength(1);
  useRecordLifecycle.setState({ phase: 'ready' });
  await act(async () => { result.current.dismiss(episodeId); });
  await waitFor(() => expect(result.current.cards).toEqual([]));
  expect(result.current.errorText).toBeNull();
});

test('a failed dismissal leaves no message behind once the card clears by itself (SAFE-6)', async () => {
  await seed(76.8);
  await evaluateWeightChange(sync);
  const { result } = await renderHook(() => useDataCards(), { wrapper });
  await waitFor(() => expect(result.current.cards).toHaveLength(1));
  await db.exec("CREATE TRIGGER refuse BEFORE UPDATE ON data_warning_episode BEGIN SELECT RAISE(ABORT, 'refused'); END");
  await act(async () => { result.current.dismiss(result.current.cards[0].episodeId); });
  await waitFor(() => expect(result.current.errorText).toBe("Couldn't dismiss this card. Try again."));
  await db.exec('DROP TRIGGER refuse');
  page = { ...emptyPage, deletedUuids: [...weightSeedUuids] };
  await act(async () => { await sync.sync('refresh'); await evaluateWeightChange(sync); });
  await waitFor(() => expect(result.current.cards).toEqual([]));
  expect(result.current.errorText).toBeNull();
});

test('an evaluation waits for the running sync, and requests before it reads share one evaluation', async () => {
  let finish!: () => void;
  const running = { whenIdle: () => new Promise<void>((resolve) => { finish = resolve; }) };
  const first = evaluateWeightChange(running);
  expect(evaluateWeightChange(running)).toBe(first);
  expect(weightWatchIdle()).toBe(false);
  await seed(76.8);
  expect(await safetyService.openDataCards()).toEqual([]);
  finish();
  await first;
  expect(await safetyService.openDataCards()).toHaveLength(1);
});

test('an unreadable record leaves the episode as it was', async () => {
  await seed(76.8);
  await evaluateWeightChange(sync);
  await db.exec('ALTER TABLE health_sample RENAME TO health_sample_gone');
  await evaluateWeightChange(sync);
  expect(await safetyService.openDataCards()).toHaveLength(1);
});

test('delete-all waits for a running evaluation, which then writes nothing', async () => {
  await seed(76.8);
  const pending = evaluateWeightChange(sync);
  useRecordLifecycle.setState({ phase: 'erasing' });
  await safetyEraseParticipant.quiesce();
  await safetyEraseParticipant.reset();
  expect(await safetyEraseParticipant.isClear()).toBe(true);
  await pending;
  expect(await db.getAll('SELECT id FROM data_warning_episode')).toEqual([]);
});
