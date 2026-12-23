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

// Damaged stored weigh-ins (SAFE-5, DATA-6): the seed is 80 kg on days 14 to 20 ago, then `currentKg`.
const damage = (from: number, to = from) => db.run(`UPDATE health_sample SET source_bundle_id = '' WHERE hk_uuid IN (${
  weightSeedUuids.slice(from, to + 1).map((uuid) => `'${uuid}'`).join(', ')})`);
const cardTexts = async () => (await safetyService.openDataCards()).map(({ card }) => card.text);
const withoutFigures = [expect.stringMatching(/^Your Trend Weight changed quickly within 14 days[^\d]*$/)];

test('weigh-ins that become unreadable never clear an open card, and the figures go; Dismiss still works', async () => {
  await seed(76.8);
  await evaluateWeightChange(sync);
  await damage(14, 20);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual(withoutFigures);
  const { result } = await renderHook(() => useDataCards(), { wrapper });
  await waitFor(() => expect(result.current.cards).toHaveLength(1));
  await act(async () => { result.current.dismiss(result.current.cards[0].episodeId); });
  await waitFor(() => expect(result.current.cards).toEqual([]));
  expect(result.current.errorText).toBeNull();
});

test('a change the readable weigh-ins show still raises the card, without figures while one behind them is unreadable', async () => {
  await seed(76.8);
  await damage(2);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual(withoutFigures);
});

test('an unreadable weigh-in that could have been the sixth keeps an open card, but raises none', async () => {
  await seed(76.8, 6);
  await damage(5);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual([]);
  await db.run("UPDATE health_sample SET source_bundle_id = 'scale'");
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toHaveLength(1);
  await damage(5);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toHaveLength(1);
});

test('unreadable weigh-ins that cannot change the result change nothing: between both averages, later the same day, or too old', async () => {
  const [latest] = weightSeed(now, { currentKg: 76.8 });
  await seed(76.8);
  await createHealthRepository(db).upsertSamples([
    { ...latest, uuid: '00000000-0000-4000-8000-00005afe0098', startMs: now + 1 - 3_600_000, endMs: now + 1 - 3_600_000 },
    { ...latest, uuid: '00000000-0000-4000-8000-00005afe0099', startMs: now - 21 * 86_400_000, endMs: now - 21 * 86_400_000 },
  ]);
  await damage(0);
  await db.run("UPDATE health_sample SET source_bundle_id = '' WHERE hk_uuid = '00000000-0000-4000-8000-00005afe0099'");
  await damage(10);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual([expect.stringContaining('3.2 kg (4.0%)')]);
  // The weight is back to 80 kg on readable weigh-ins, so the card clears despite the damaged rows.
  await db.run("UPDATE health_sample SET value = 80 WHERE source_bundle_id <> ''");
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual([]);
});

test('a weigh-in with an unreadable date never blocks later cards once the open one is dismissed', async () => {
  await seed(76.8);
  await db.run("UPDATE health_sample SET start_ms = 'x', end_ms = 'x' WHERE hk_uuid = ?", [weightSeedUuids[20]]);
  await evaluateWeightChange(sync);
  await db.run('UPDATE health_sample SET value = 80');
  await evaluateWeightChange(sync);
  const [open] = await safetyService.openDataCards();
  expect(open.card.text).toEqual(withoutFigures[0]);
  await safetyService.dismissDataCard(open.episodeId);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual([]);
  // Not a new seed: that would repair the damaged row.
  await db.run('UPDATE health_sample SET value = 76.8 WHERE start_ms > ?', [now - 14 * 86_400_000]);
  await evaluateWeightChange(sync);
  expect(await cardTexts()).toEqual(withoutFigures);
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
