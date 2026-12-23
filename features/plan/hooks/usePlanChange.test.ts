import { createElement, type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { PlanChangeError } from '../plan-changes.core';
import type { PlanChangeDetail, PlanScreenData } from '../plan-changes.types';
import { planChangeService } from '../services/plan-change-service';
import { usePlanChange, usePlanChangeActions, usePlanChangeDetail, usePlanScreen, useRecommendation } from './usePlanChange';

jest.mock('../services/plan-change-service', () => ({
  planChangeService: { pending: jest.fn(), byNumber: jest.fn(), screen: jest.fn(), list: jest.fn(), apply: jest.fn(), notNow: jest.fn(), revert: jest.fn() },
}));
const service = jest.mocked(planChangeService);
const detail: PlanChangeDetail = {
  change: { number: 1, kind: 'frequency', direction: 'down', state: 'proposed', before: 4, after: 3, snapshot: {}, createdAt: 1, resolvedAt: null, appliedAt: null, supersededBy: null },
  explanation: { title: 'Weekly target 4 → 3 sessions', beforeText: '4', afterText: '3', why: 'w', evidence: [], effect: 'e', horizon: 'h', howToReverse: 'r' },
  revertible: false,
};
let client: QueryClient;
beforeEach(() => {
  jest.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, networkMode: 'always' }, mutations: { retry: false, gcTime: Infinity, networkMode: 'always' } } });
  service.byNumber.mockResolvedValue(detail);
  service.pending.mockResolvedValue(detail);
});
afterEach(() => { client.clear(); });
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);

test('after Apply commits, the slot empties because every read is refreshed', async () => {
  const { result } = await renderHook(() => ({ card: useRecommendation(), actions: usePlanChangeActions() }), { wrapper });
  await waitFor(() => expect(result.current.card?.number).toBe(1));
  service.apply.mockImplementation(async () => { service.pending.mockResolvedValue(null); });
  await act(() => { result.current.actions.apply(1); });
  await waitFor(() => expect(result.current.card).toBeNull());
  expect(service.apply).toHaveBeenCalledWith(1);
  expect(result.current.actions.failure).toBeNull();
});

test('a failed Not now keeps the proposal and says it was not saved', async () => {
  service.notNow.mockRejectedValue(new Error('disk full'));
  const { result } = await renderHook(() => ({ card: useRecommendation(), actions: usePlanChangeActions() }), { wrapper });
  await waitFor(() => expect(result.current.card).not.toBeNull());
  await act(() => { result.current.actions.notNow(1); });
  await waitFor(() => expect(result.current.actions.failure).toEqual({ number: 1, text: 'Not saved. Nothing was changed. Try again.' }));
  expect(result.current.card?.number).toBe(1);
  await act(() => { result.current.actions.clearFailure(); });
  await waitFor(() => expect(result.current.actions.failure).toBeNull());
});

test('the explanation: missing, unreadable and ready are told apart', async () => {
  const missing = await renderHook(() => usePlanChangeDetail(null), { wrapper });
  expect(missing.result.current).toEqual({ status: 'missing' });
  service.byNumber.mockRejectedValueOnce(new Error('read'));
  const { result } = await renderHook(() => usePlanChangeDetail(1), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('error'));
  await act(() => { if (result.current.status === 'error') result.current.retry(); });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', pending: true, number: 1 }));
});

test('after Apply commits, a refresh that fails never leaves the applied change on offer', async () => {
  const { result } = await renderHook(() => ({ card: useRecommendation(), actions: usePlanChangeActions() }), { wrapper });
  await waitFor(() => expect(result.current.card?.number).toBe(1));
  service.apply.mockImplementation(async () => { service.pending.mockRejectedValue(new Error('read')); });
  await act(() => { result.current.actions.apply(1); });
  await waitFor(() => expect(result.current.card).toBeNull());
  expect(result.current.actions.failure).toBeNull();
});

test('a refused action refreshes the screen, which was showing a change that is no longer current', async () => {
  const { result } = await renderHook(() => ({ card: useRecommendation(), actions: usePlanChangeActions() }), { wrapper });
  await waitFor(() => expect(result.current.card?.number).toBe(1));
  service.revert.mockImplementation(async () => { service.pending.mockResolvedValue(null); throw new PlanChangeError('notRevertible'); });
  await act(() => { result.current.actions.revert(1); });
  await waitFor(() => expect(result.current.card).toBeNull());
  expect(result.current.actions).toMatchObject({ busy: false, failure: { number: 1, text: 'This change can no longer be reverted. Nothing was changed.' } });
});

test('usePlanChange: no change asked for, one that is gone and one that can’t be read are told apart', async () => {
  const none = await renderHook(() => usePlanChange(null), { wrapper });
  expect(none.result.current).toEqual({ status: 'ready', value: null });
  expect(service.byNumber).not.toHaveBeenCalled();
  const renders: ReturnType<typeof usePlanChange>[] = [];
  const found = await renderHook(() => { const read = usePlanChange(1); renders.push(read); return read; }, { wrapper });
  expect(renders[0]).toEqual({ status: 'loading', value: null });
  await waitFor(() => expect(found.result.current).toMatchObject({ status: 'ready', value: { change: { number: 1 } } }));
  service.byNumber.mockResolvedValueOnce(null);
  const gone = await renderHook(() => ({ change: usePlanChange(2), screen: usePlanChangeDetail(2) }), { wrapper });
  await waitFor(() => expect(gone.result.current).toEqual({ change: { status: 'ready', value: null }, screen: { status: 'missing' } }));
  service.byNumber.mockRejectedValueOnce(new Error('read'));
  const failed = await renderHook(() => usePlanChange(3), { wrapper });
  await waitFor(() => expect(failed.result.current).toEqual({ status: 'error', value: null }));
});

test('the Plan screen: a failed read and a record without a plan are errors, and retry recovers', async () => {
  let failRead!: () => void;
  service.screen.mockReturnValueOnce(new Promise((_, reject) => { failRead = () => reject(new Error('read')); }))
    .mockResolvedValueOnce({ versions: [], changes: [], revertible: [], skippedCount: 0 });
  const { result } = await renderHook(usePlanScreen, { wrapper });
  expect(result.current).toEqual({ status: 'loading' });
  failRead();
  await waitFor(() => expect(result.current.status).toBe('error'));
  const retry = () => act(() => { if (result.current.status === 'error') result.current.retry(); });
  await retry();
  await waitFor(() => expect(service.screen).toHaveBeenCalledTimes(2));
  expect(result.current.status).toBe('error');
  service.screen.mockResolvedValue({
    versions: [{ number: 1, createdAt: 1, source: 'Onboarding', sourceRef: null, diff: {}, snapshot: { goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2250, proteinFloorG: 144, weeklySessionTarget: 4, trainingProgram: { rotation: [] } } }],
    changes: [detail], revertible: [], skippedCount: 1,
  } as unknown as PlanScreenData);
  await retry();
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', current: { label: 'Plan v1' }, proposed: { number: 1 }, skippedText: '1 Plan Change couldn’t be read and was skipped.' }));
});
