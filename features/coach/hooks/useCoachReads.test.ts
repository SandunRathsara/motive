import { at, setNow, today } from '../coach.test-clock';
import { createElement, type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { declinePlanChangeIn } from '@/features/plan/verification';
import { runOpenReviews } from '@/features/reviews';
import { trainingVerificationScenarios } from '@/features/workouts/verification';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { useLastCoachingContext } from '@/store/last-coaching-context';
import { assembleRequest } from '../coach.context';
import { openCoachRecord, seedCoachSession } from '../coach.test-kit';
import { readCoachSnapshot } from '../services/coach-snapshot';
import type { SourceTarget } from '../services/coach-sources';
import { coachVerificationScenarios } from '../verification';
import { useCitedSource, useCoachOverview, useCoachThreads, useSentContext } from './useCoachReads';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const now = at(today);
let db: SqlExecutor;
let client: QueryClient;
beforeEach(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  setNow(now);
  db = await openCoachRecord(at('2026-11-01'));
  jest.mocked(requireRecord).mockReturnValue(db);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, networkMode: 'always' } } });
});
afterEach(async () => { client.clear(); useLastCoachingContext.getState().clear(); await db.close(); jest.restoreAllMocks(); });
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
const render = <T>(hook: () => T) => renderHook(hook, { wrapper });
/** The record can't be reached until the returned function is called. */
const breakRecord = () => { jest.mocked(requireRecord).mockImplementation(() => { throw new Error('closed'); }); return () => jest.mocked(requireRecord).mockReturnValue(db); };

test('the tab explains the pending Plan Change first, then the resolved ones, without consent', async () => {
  await db.transaction((tx) => trainingVerificationScenarios.find(({ id }) => id === 'pending-and-held')!.load(tx, now));
  await runOpenReviews(now);
  const renders: ReturnType<typeof useCoachOverview>[] = [];
  const { result } = await render(() => { const overview = useCoachOverview(); renders.push(overview); return overview; });
  expect(renders[0]).toEqual({ status: 'loading' });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', changes: [{ number: 1, stateText: 'Waiting for your decision', explanation: { why: expect.any(String) } }] }));
  await db.transaction((tx) => declinePlanChangeIn(tx, 1, now));
  await act(() => client.invalidateQueries());
  await waitFor(() => expect(result.current).toMatchObject({ changes: [{ number: 2, stateText: 'Waiting for your decision' }, { number: 1, stateText: 'Not now' }] }));
});

test('no Plan Changes is an empty list, and a failed read is an error that can be retried', async () => {
  const mend = breakRecord();
  const { result } = await render(useCoachOverview);
  await waitFor(() => expect(result.current.status).toBe('error'));
  mend();
  await act(() => { if (result.current.status === 'error') result.current.retry(); });
  await waitFor(() => expect(result.current).toEqual({ status: 'ready', changes: [] }));
});

test('earlier conversations come newest first, and unreadable ones are counted', async () => {
  await db.transaction((tx) => coachVerificationScenarios.find(({ id }) => id === 'coach-threads')!.load(tx, now));
  await db.run("INSERT INTO coach_thread (id, created_at, plan_change_number, closed_at, closed_by_escalation) VALUES ('about', ?, 3, NULL, 0)", [at('2026-12-01', '03:00')]);
  await db.run("INSERT INTO coach_thread (id, created_at, plan_change_number, closed_at, closed_by_escalation) VALUES ('bad', 1.5, NULL, NULL, 0)");
  const { result } = await render(useCoachThreads);
  await waitFor(() => expect(result.current).toEqual({
    status: 'ready', skippedText: '1 conversation couldn’t be read and is not shown.', threads: [
      { id: 'coach-fixture-closed', title: 'I get chest pain on the stairs', detail: 'Mon 7 Dec · Ended with a safety card' },
      { id: 'coach-fixture-answered', title: 'How did my last session go?', detail: 'Sat 5 Dec' },
      { id: 'about', title: 'Plan Change #3', detail: 'Mon 30 Nov' },
    ],
  }));
});

test('What the coach can see is empty until something is sent, then reads back exactly that body', async () => {
  const { result } = await render(useSentContext);
  expect(result.current).toBeNull();
  await seedCoachSession(db, 'stored', at('2026-12-09'));
  const assembled = assembleRequest({ snapshot: await readCoachSnapshot(now, null), question: 'How am I doing?', turns: [] });
  if (!assembled.ok) throw new Error(assembled.reason);
  await act(() => { useLastCoachingContext.getState().hold({ body: assembled.body, at: at(today, '03:05') }); });
  expect(result.current).toMatchObject({ exactText: assembled.body, sentText: 'Sent Thu 10 Dec at 03:05' });
  const rows = (title: string) => result.current?.sections.find((section) => section.title === title)?.rows;
  expect(rows('Sets from the last 7 days')).toEqual([{ label: expect.any(String), value: '62.5 × 8', note: expect.stringContaining('Wed 9 Dec') }]);
  expect(rows('How much is known')).toContainEqual({ label: 'Weight', value: '0 of 28 days' });
  await act(() => { useLastCoachingContext.getState().clear(); });
  expect(result.current).toBeNull();
});

test('a citation opens ready, missing or as an error it can recover from', async () => {
  const renders: ReturnType<typeof useCitedSource>[] = [];
  const open = (target: SourceTarget | null) => render(() => { const source = useCitedSource(target); renders.push(source); return source; });
  const plan = await open({ kind: 'plan', id: '1', day: null });
  expect(renders[0]).toEqual({ status: 'loading' });
  await waitFor(() => expect(plan.result.current).toMatchObject({ status: 'ready', title: 'Plan v1' }));
  for (const target of [null, { kind: 'plan', id: '9', day: null } as const]) {
    const { result } = await open(target);
    await waitFor(() => expect(result.current).toEqual({ status: 'missing' }));
  }
  const mend = breakRecord();
  const day = await open({ kind: 'day', id: today, day: today });
  await waitFor(() => expect(day.result.current.status).toBe('error'));
  mend();
  await act(() => { if (day.result.current.status === 'error') day.result.current.retry(); });
  await waitFor(() => expect(day.result.current).toMatchObject({ status: 'ready', title: 'Thu 10 Dec' }));
});
