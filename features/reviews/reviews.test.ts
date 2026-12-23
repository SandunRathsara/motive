import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { refreshOnOpenAttempted } from '@/features/health';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { useReviewsOnOpen } from './hooks/useReviewsOnOpen';
import { openReviews } from './reviews.registry';
import type { OpenReview } from './reviews.types';
import { runOpenReviews } from './services/run-open-reviews';

jest.mock('@/features/health', () => ({ ...jest.requireActual('@/features/health'), refreshOnOpenAttempted: jest.fn() }));
jest.mock('./reviews.registry', () => ({ openReviews: [{ key: 'training', runIfDue: jest.fn() }] }));
const refresh = jest.mocked(refreshOnOpenAttempted);
const runIfDue = jest.mocked(openReviews[0].runIfDue);

beforeEach(() => {
  jest.clearAllMocks();
  runIfDue.mockResolvedValue(undefined);
  useRecordLifecycle.setState({ phase: 'ready' });
});
afterEach(() => { jest.restoreAllMocks(); });

test('reviews run in order with one time, and a failing one never stops the next', async () => {
  const log = jest.spyOn(console, 'info').mockImplementation(() => {});
  const calls: [string, number][] = [];
  const review = (key: OpenReview['key'], fails = false): OpenReview => ({ key, runIfDue: async (now) => { calls.push([key, now]); if (fails) throw new Error('private detail'); } });
  await runOpenReviews(5, [review('nutrition', true), review('training')]);
  expect(calls).toEqual([['nutrition', 5], ['training', 5]]);
  expect(log.mock.calls).toEqual([['review_failed', { errorCode: 'reviewFailed' }]]);
});

test('nothing runs while the record is erasing', async () => {
  useRecordLifecycle.setState({ phase: 'erasing' });
  await runOpenReviews(5);
  expect(runIfDue).not.toHaveBeenCalled();
});

test('each open waits for the Health refresh attempt, then reviews, even when that attempt fails', async () => {
  const originalState = AppState.currentState;
  AppState.currentState = 'active';
  let change!: (state: AppStateStatus) => void;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => { change = listener; return { remove: () => {} }; });
  let settle!: () => void;
  refresh.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
  const { rerender } = await renderHook(({ enabled }: { enabled: boolean }) => useReviewsOnOpen(enabled), { initialProps: { enabled: false } });
  expect(refresh).not.toHaveBeenCalled();
  await rerender({ enabled: true });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(runIfDue).not.toHaveBeenCalled();
  await act(async () => { settle(); });
  expect(runIfDue).toHaveBeenCalledTimes(1);
  refresh.mockRejectedValueOnce(new Error('offline'));
  await act(async () => { change('background'); change('active'); });
  expect(runIfDue).toHaveBeenCalledTimes(2);
  AppState.currentState = originalState;
});
