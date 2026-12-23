import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { foodKeys } from '@/features/food';
import { planKeys, planStore, type PlanVersion } from '@/features/plan';
import { loggedDayContent } from '../nutrition.view-models';
import { nutritionReads } from '../services/nutrition-reads';
import { nutritionKeys } from './query-keys';
import { useLoggedDay } from './useLoggedDay';

const day = '2026-11-20';
const clients: QueryClient[] = [];
async function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: Infinity }, mutations: { retry: false, networkMode: 'always', gcTime: Infinity } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { client, ...await renderHook(() => useLoggedDay(day), { wrapper }) };
}
beforeEach(() => {
  jest.spyOn(planStore, 'current').mockResolvedValue({ status: 'present', version: { number: 1 } as PlanVersion, skippedCount: 0 });
  jest.spyOn(nutritionReads, 'loggedDay').mockResolvedValue(loggedDayContent('logged', null));
});
afterEach(() => { clients.splice(0).forEach((client) => client.clear()); jest.restoreAllMocks(); });

test('one tap marks the day, then nutrition and intake keys refresh', async () => {
  const setMark = jest.spyOn(nutritionReads, 'setMark').mockResolvedValue(undefined);
  const { result, client } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  jest.mocked(nutritionReads.loggedDay).mockResolvedValue(loggedDayContent('notFullyLogged', 'notFullyLogged'));
  await act(async () => { result.current.setMark('notFullyLogged'); });
  await waitFor(() => expect(result.current.content?.statusText).toBe('Not fully logged'));
  expect(setMark).toHaveBeenCalledWith(day, 'notFullyLogged');
  expect(invalidate).toHaveBeenCalledWith({ queryKey: nutritionKeys.all });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: foodKeys.intake });
  expect(result.current.errorText).toBeNull();
});

test('a failed write is shown as not saved and the day stays editable', async () => {
  jest.spyOn(nutritionReads, 'setMark').mockRejectedValue(new Error('writeFailed'));
  const { result } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(async () => { result.current.setMark('notFullyLogged'); });
  await waitFor(() => expect(result.current.errorText).toMatch(/^Not saved\./));
  expect(result.current).toMatchObject({ busy: false, status: 'ready', content: { statusText: 'Logged Day' } });
});

test('an applied target recomputes the day, and an unreadable plan is an error, never a guess', async () => {
  const { result, client } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const calls = jest.mocked(nutritionReads.loggedDay).mock.calls.length;
  jest.mocked(planStore.current).mockResolvedValue({ status: 'present', version: { number: 2 } as PlanVersion, skippedCount: 0 });
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await waitFor(() => expect(jest.mocked(nutritionReads.loggedDay).mock.calls.length).toBeGreaterThan(calls));
  jest.mocked(planStore.current).mockResolvedValue({ status: 'invalid', version: null, skippedCount: 1 });
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'error', content: null }));
});
