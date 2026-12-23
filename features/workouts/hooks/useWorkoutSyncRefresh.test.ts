import { createElement, type PropsWithChildren } from 'react';
import { renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HealthSignalType } from '@/features/health';
import { workoutKeys } from './query-keys';
import { useWorkoutSyncRefresh } from './useWorkoutSyncRefresh';

let mockCommit: ((types: readonly HealthSignalType[]) => void) | null = null;
jest.mock('@/features/health', () => ({
  getHealthSync: () => ({ onCommitted: (listener: typeof mockCommit) => { mockCommit = listener; return () => { mockCommit = null; }; } }),
}));

test('only a Health workout commit makes training reads stale, and unmounting unsubscribes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  client.setQueryData(workoutKeys.today, {});
  const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
  const { unmount } = await renderHook(() => useWorkoutSyncRefresh(), { wrapper });
  mockCommit?.(['bodyMass']);
  expect(client.getQueryState(workoutKeys.today)?.isInvalidated).toBe(false);
  mockCommit?.(['workout']);
  expect(client.getQueryState(workoutKeys.today)?.isInvalidated).toBe(true);
  await unmount();
  expect(mockCommit).toBeNull();
  client.clear();
});
