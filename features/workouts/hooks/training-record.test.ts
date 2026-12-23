// Training hooks over a real migrated record and the real services; only the record handle and HealthKit are supplied by the test.
import '@/lib/utils/testing/late-date-now';
import { createElement, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { createHealthSync, healthEraseParticipant, setActiveHealthSync, type HealthSync } from '@/features/health';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { useActiveWorkout } from '@/store/active-workout';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { openTestRecord } from '../services/service-test-kit';
import { workoutService } from '../services/workout-service';
import { starterSessionTemplate } from '../workouts.content';
import { undoWindow } from '../workouts.undo';
import { useExerciseHistory } from './useExerciseHistory';
import { useHealthLinkTexts } from './useHealthLinkTexts';
import { useSessionSummary } from './useSessionSummary';
import { useTodayTraining } from './useTodayTraining';
import { useTrainingWeek } from './useTrainingWeek';
import { useUndo } from './useUndo';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const minute = 60_000;
const templateId = starterSessionTemplate.id;
const [squat] = starterSessionTemplate.exercises;
const notSaved = 'Not saved. Nothing was changed. Try again.';
const inProgress = 'A session is already in progress. Resume it or finish it first.';
const sunday = new Date(2026, 10, 15, 18).getTime();
const mondayAt4 = new Date(2026, 10, 16, 4).getTime();

type Adapter = Parameters<typeof createHealthSync>[0]['adapter'];
type Page = Awaited<ReturnType<Adapter['anchoredFetch']>>;
const emptyPage: Page = { samples: [], deletedUuids: [], anchor: 'end', hasMore: false };
const defaults = queryClient.getDefaultOptions();
let db: SqlExecutor;
let sync: HealthSync;
let workouts: Page;

const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client: queryClient }, children);
const render = async <T,>(hook: () => T) => (await renderHook(hook, { wrapper })).result;
const ready = (result: { current: { model: { status: string } } }) => waitFor(() => expect(result.current.model.status).toBe('ready'));
/** A real SQLite refusal for every later write of this kind. */
const refuse = (write: string) => db.exec(`CREATE TRIGGER refuse BEFORE ${write} BEGIN SELECT RAISE(ABORT, 'refused'); END`);
const allow = () => db.exec('DROP TRIGGER refuse');
const logSquat = (sessionId: string) => workoutService.logSet({ sessionId, templateExerciseId: squat.id, loadKg: 60, reps: 8, durationMs: 0 });
/** A finished one-set session, 40 minutes long. */
async function train(startedAt: number) {
  jest.setSystemTime(startedAt);
  const { id } = await workoutService.startSession(templateId);
  await logSquat(id);
  jest.setSystemTime(startedAt + 40 * minute);
  await workoutService.finishSession(id);
  return id;
}
const watchWorkout = (startMs: number, endMs: number) => ({
  uuid: '00000000-0000-4000-8000-000000000001', type: 'workout' as const, activityType: 50, startMs, endMs,
  source: { bundleId: 'watch', name: 'Watch' }, sourceRevision: {}, device: null, userEntered: false,
});

beforeEach(async () => {
  jest.useFakeTimers({ now: sunday });
  jest.spyOn(console, 'info').mockImplementation(() => {});
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, gcTime: Infinity }, mutations: { ...defaults.mutations, gcTime: Infinity } });
  db = await openTestRecord(undefined, sunday - 30 * 86_400_000);
  jest.mocked(requireRecord).mockReturnValue(db);
  workouts = emptyPage;
  sync = createHealthSync({
    connection: db, now: () => Date.now(),
    adapter: {
      isAvailable: async () => true, requestReadAuthorization: async () => {}, requestStatus: async () => 'unnecessary',
      anchoredFetch: async (type) => (type === 'workout' ? workouts : emptyPage),
    },
  });
  setActiveHealthSync(sync);
});
afterEach(async () => {
  await cleanup();
  await healthEraseParticipant.reset();
  undoWindow.clear();
  useActiveWorkout.getState().reset();
  useRecordLifecycle.setState({ phase: 'ready' });
  queryClient.clear();
  queryClient.setDefaultOptions(defaults);
  await db.close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Train', () => {
  test('the week rolls over at Monday 04:00 while the screen stays open, and not before (TRN-2)', async () => {
    await train(sunday - 60 * minute);
    // Started before the boundary, finished after it: it belongs to the week it started in.
    const late = await train(mondayAt4 - 20 * minute);
    jest.setSystemTime(mondayAt4 - 1_000);
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ completed: 2, progressText: '2 of 3 sessions' });
    await act(async () => { await jest.advanceTimersByTimeAsync(1_000); });
    await waitFor(() => expect(week.current.model).toMatchObject({ status: 'ready', completed: 0, progressText: '0 of 3 sessions' }));
    expect(week.current.model).toMatchObject({ recentSessions: [{ sessionId: late }, {}] });
  });

  test('returning to the app in a new week shows the new week', async () => {
    await train(sunday - 60 * minute);
    const listeners: ((state: 'active') => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.push(listener as (state: 'active') => void);
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ completed: 1 });
    // Timers don't run while iOS has the app suspended.
    jest.setSystemTime(mondayAt4 + 60 * minute);
    await act(async () => { for (const listener of listeners) listener('active'); });
    await waitFor(() => expect(week.current.model).toMatchObject({ status: 'ready', completed: 0 }));
  });

  test('an unreadable log is an error with a retry, never an empty week', async () => {
    await db.exec('ALTER TABLE workout_session RENAME TO hidden');
    const week = await render(useTrainingWeek);
    await waitFor(() => expect(week.current.model.status).toBe('error'));
    expect(week.current.resume()).toBeNull();
    await db.exec('ALTER TABLE hidden RENAME TO workout_session');
    await act(async () => { if (week.current.model.status === 'error') week.current.model.retry(); });
    await ready(week);
  });

  test('an unreadable unfinished workout is as good as gone: Start opens a new one', async () => {
    const { id } = await workoutService.startSession(templateId);
    await db.run("UPDATE workout_session SET prescription_json = '{}' WHERE id = ?", [id]);
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ active: null, recentSessions: [] });
    let started: string | null = null;
    await act(async () => { started = await week.current.startTemplate(templateId); });
    expect(started).not.toBeNull();
    expect(week.current.errorText).toBeUndefined();
    await waitFor(() => expect(week.current.model).toMatchObject({ active: { sessionId: started } }));
  });

  test('a relaunch resumes the session with the rest that is still running (TRN-3)', async () => {
    const { id } = await workoutService.startSession(templateId);
    const { set } = await logSquat(id);
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ active: { sessionId: id, detail: '1 set logged' } });
    await act(() => { expect(week.current.resume()).toBe(id); });
    expect(useActiveWorkout.getState()).toMatchObject({ activeSessionId: id, restDeadline: set.committedAt + 90_000 });
  });
});

describe('a start that failed', () => {
  const both = async () => {
    const screens = await render(() => ({ today: useTodayTraining(), week: useTrainingWeek() }));
    await waitFor(() => expect([screens.current.today.model.status, screens.current.week.model.status]).toEqual(['ready', 'ready']));
    return screens;
  };

  test('on Today loses its message once Train starts the session, and it stays gone after the finish', async () => {
    const screens = await both();
    await refuse('INSERT ON workout_session');
    await act(async () => { expect(await screens.current.today.open()).toBeNull(); });
    await waitFor(() => expect(screens.current.today.errorText).toBe(notSaved));
    await allow();
    let id: string | null = null;
    await act(async () => { id = await screens.current.week.startTemplate(templateId); });
    expect(id).not.toBeNull();
    await waitFor(() => expect(screens.current.today.model).toMatchObject({ action: 'resume', sessionId: id }));
    expect(screens.current.today.errorText).toBeUndefined();
    await act(async () => { await workoutService.finishSession(id!); await queryClient.invalidateQueries(); });
    await waitFor(() => expect(screens.current.today.model).toMatchObject({ action: 'start' }));
    expect(screens.current.today.errorText).toBeUndefined();
  });

  test('because another session runs shows that session to resume, and its message ends with it', async () => {
    const screens = await both();
    const { id } = await workoutService.startSession(templateId); // The screens haven't read this one yet.
    await act(async () => { expect(await screens.current.week.startTemplate(templateId)).toBeNull(); });
    await waitFor(() => expect(screens.current.week.errorText).toBe(inProgress));
    expect(screens.current.week.model).toMatchObject({ active: { sessionId: id } });
    await act(async () => { await workoutService.finishSession(id); await queryClient.invalidateQueries(); });
    await waitFor(() => expect(screens.current.week.model).toMatchObject({ active: null }));
    expect(screens.current.week.errorText).toBeUndefined();
  });
});

describe('undo', () => {
  test('a deleted active session comes back with its sets and the rest that was running', async () => {
    const { id } = await workoutService.startSession(templateId);
    const { set } = await logSquat(id);
    const { undo: token } = await workoutService.deleteSession(id);
    undoWindow.offer(token, 'Session deleted');
    const undo = await render(useUndo);
    await act(async () => { expect(await undo.current.undo()).toBe(true); });
    expect((await workoutService.readSession(id)).session.sets).toEqual([set]);
    expect(useActiveWorkout.getState()).toMatchObject({ activeSessionId: id, restDeadline: set.committedAt + 90_000, restSeconds: 90 });
  });

  test('a refused undo can be tried again from another screen, and its message leaves with the offer', async () => {
    const id = await train(sunday - 60 * minute);
    undoWindow.offer((await workoutService.deleteSession(id)).undo, 'Session deleted');
    await refuse('INSERT ON workout_session');
    const first = await render(useUndo);
    const next = await render(useUndo); // The tab bar's toast, after the summary closes.
    await act(async () => { expect(await first.current.undo()).toBe(false); });
    expect(next.current).toMatchObject({ offer: { label: 'Session deleted' }, errorText: notSaved });
    await allow();
    await act(async () => { expect(await next.current.undo()).toBe(true); });
    expect((await workoutService.readSession(id)).session).toMatchObject({ completed: true });
    expect([first.current.errorText, next.current.errorText, next.current.offer]).toEqual([undefined, undefined, null]);
  });

  test('a refused undo that is left alone goes after its five seconds', async () => {
    const id = await train(sunday - 60 * minute);
    undoWindow.offer((await workoutService.deleteSession(id)).undo, 'Session deleted');
    await refuse('INSERT ON workout_session');
    const undo = await render(useUndo);
    await act(async () => { await undo.current.undo(); });
    expect(undo.current.errorText).toBe(notSaved);
    await act(async () => { await jest.advanceTimersByTimeAsync(5_000); });
    expect(undo.current).toMatchObject({ offer: null, errorText: undefined });
  });

  test('a newer offer is kept when an older undo fails, and carries the message', () => {
    const older = undoWindow.offer({ kind: 'deleteSet', setId: 'a' }, 'Set logged');
    undoWindow.offer({ kind: 'deleteSet', setId: 'b' }, 'Set logged');
    undoWindow.fail(older, new Error('refused'));
    expect(undoWindow.get()).toMatchObject({ token: { setId: 'b' }, error: expect.any(Error) });
  });
});

describe('Health workouts beside sessions (SIG-9)', () => {
  test('one that syncs while the summary is open links to the session, on the summary and in Health Signals', async () => {
    const id = await train(sunday - 60 * minute);
    const screens = await render(() => ({ summary: useSessionSummary(id) }));
    await waitFor(() => expect(screens.current.summary.model).toMatchObject({ status: 'ready', linkedWorkoutText: null }));
    workouts = { ...emptyPage, samples: [watchWorkout(sunday - 58 * minute, sunday - 22 * minute)] };
    await act(async () => { await sync.sync('refresh'); });
    await waitFor(() => expect(screens.current.summary.model).toMatchObject({ linkedWorkoutText: expect.stringMatching(/^Linked: .* · 36 min$/) }));
    const links = await render(useHealthLinkTexts);
    await waitFor(() => expect(Object.values(links.current)).toEqual([`Linked to ${starterSessionTemplate.name}`]));
  });

  test('unreadable Health data leaves Train working, without Other Activity', async () => {
    const id = await train(sunday - 60 * minute);
    await db.exec('ALTER TABLE health_sample RENAME TO hidden');
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ completed: 1, recentSessions: [{ sessionId: id, linkedWorkoutText: null }], otherActivity: [] });
  });
});

test('deleting a session on its summary leaves no trace of it in history; a refused delete says so and keeps it', async () => {
  const id = await train(sunday - 60 * minute);
  const screens = await render(() => ({ summary: useSessionSummary(id), history: useExerciseHistory(squat.exerciseId) }));
  await waitFor(() => expect([screens.current.summary.model.status, screens.current.history.status]).toEqual(['ready', 'ready']));
  const sessions = () => (screens.current.history as unknown as { sessions: unknown[] }).sessions;
  expect(sessions()).toHaveLength(1);
  await refuse('DELETE ON workout_session');
  await act(async () => { expect(await screens.current.summary.deleteSession()).toBe(false); });
  await waitFor(() => expect(screens.current.summary.errorText).toBe(notSaved));
  // The sets went in the same transaction, so they are still there too.
  expect((await workoutService.readSession(id)).session.sets).toHaveLength(1);
  await allow();
  await act(async () => { expect(await screens.current.summary.deleteSession()).toBe(true); });
  await waitFor(() => expect(screens.current.summary.model.status).toBe('missing'));
  expect(sessions()).toEqual([]);
  expect(screens.current.summary.errorText).toBeUndefined();
});

describe('training that can’t be read is said, not silently left out (DATA-6)', () => {
  const breakWorkout = (id: string) => db.run("UPDATE workout_session SET prescription_json = '{}' WHERE id = ?", [id]);
  /** The damage is in the exercise id itself, which history would otherwise match by. */
  const breakSets = (id: string) => db.run("UPDATE set_entry SET exercise_id = '' WHERE session_id = ?", [id]);

  test('Train names this week’s workout beside the count, and everything beside the list', async () => {
    const lastWeek = await train(sunday - 8 * 24 * 60 * minute);
    const kept = await train(sunday - 120 * minute);
    const broken = await train(sunday - 60 * minute);
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ completed: 2, weekSkippedText: null, skippedText: null });
    await workoutService.logSet({ sessionId: kept, templateExerciseId: squat.id, loadKg: 60, reps: 8, durationMs: 0 });
    await breakWorkout(broken); await breakWorkout(lastWeek);
    await db.run("UPDATE set_entry SET exercise_id = '' WHERE session_id = ? AND set_index = 1", [kept]);
    await act(async () => { await queryClient.invalidateQueries(); });
    await waitFor(() => expect(week.current.model).toMatchObject({
      completed: 1, recentSessions: [{ sessionId: kept }],
      weekSkippedText: '1 workout this week couldn’t be read, so it isn’t counted.',
      skippedText: '2 workouts (1 from this week) and 1 set couldn’t be read and were left out. They’re kept in your record.',
    }));
  });

  test('a workout whose only sets are unreadable is still listed, and the week says it isn’t counted', async () => {
    const id = await train(sunday - 60 * minute);
    await breakSets(id);
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({
      completed: 0, recentSessions: [{ sessionId: id }],
      weekSkippedText: '1 workout this week couldn’t be fully read, so it isn’t counted.',
      skippedText: '1 set couldn’t be read and was left out. It’s kept in your record.',
    });
  });

  test('an unreadable unfinished workout is never mentioned', async () => {
    await breakWorkout((await workoutService.startSession(templateId)).id);
    const week = await render(useTrainingWeek);
    await ready(week);
    expect(week.current.model).toMatchObject({ weekSkippedText: null, skippedText: null });
  });

  test('a summary and an exercise’s history count only their own unreadable sets', async () => {
    const id = await train(sunday - 120 * minute);
    const other = await train(sunday - 60 * minute);
    await breakSets(id);
    const bench = starterSessionTemplate.exercises[1];
    const screens = await render(() => ({
      broken: useSessionSummary(id).model, whole: useSessionSummary(other).model,
      squat: useExerciseHistory(squat.exerciseId), bench: useExerciseHistory(bench.exerciseId),
    }));
    await waitFor(() => expect(Object.values(screens.current).map((model) => model.status)).toEqual(['ready', 'ready', 'ready', 'ready']));
    expect(screens.current).toMatchObject({
      broken: { skippedText: '1 set couldn’t be read, so it isn’t included here. It’s kept in your record.' }, whole: { skippedText: null },
      squat: { sessions: [{ sessionId: other }], skippedText: '1 set of this exercise couldn’t be read and was left out. It’s kept in your record.' },
      bench: { sessions: [], skippedText: null },
    });
  });
});
