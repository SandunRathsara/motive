import { createElement, type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { PlanChangeDetail } from '../plan-changes.types';
import { planChangeService } from '../services/plan-change-service';
import { usePlanChangeActions, usePlanChangeDetail, useRecommendation } from './usePlanChange';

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
