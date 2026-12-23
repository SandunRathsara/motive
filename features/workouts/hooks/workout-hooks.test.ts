import { createElement, type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { planKeys } from '@/features/plan';
import { useActiveWorkout } from '@/store/active-workout';
import { workoutService } from '../services/workout-service';
import { WorkoutsError } from '../workouts.errors';
import { progressionPrescription } from '../workouts.history';
import { computeProgression } from '../workouts.progression';
import type { SetEntry, TemplateExercise, WorkoutSession } from '../workouts.schemas';
import { undoWindow } from '../workouts.undo';
import type { ChatAnswer, ChatViewModel } from '../workouts.chat';
import { workoutKeys } from './query-keys';
import { useActiveSession } from './useActiveSession';
import { useProgramEditor } from './useProgramEditor';
import { useSessionSummary } from './useSessionSummary';
import { useTodayTraining } from './useTodayTraining';
import { useTrainingSettings } from './useTrainingSettings';
import { useUndo } from './useUndo';

jest.mock('../services/workout-service', () => ({
  workoutService: {
    readToday: jest.fn(), readOverview: jest.fn(), readSession: jest.fn(), readSummary: jest.fn(), readExerciseHistory: jest.fn(), readProgram: jest.fn(),
    startSession: jest.fn(), logSet: jest.fn(), editSet: jest.fn(), deleteSet: jest.fn(), finishSession: jest.fn(), deleteSession: jest.fn(),
    undo: jest.fn(), saveProgram: jest.fn(),
  },
}));
const service = jest.mocked(workoutService);
type SetAnswer = Extract<ChatAnswer, { type: 'log' }>;

const squat: TemplateExercise = { id: 'sq', exerciseId: 'back-squat', workingSets: 3, repRange: { min: 6, max: 10 }, incrementKg: 2.5 };
const t0 = Date.UTC(2026, 10, 9, 10);
const session = (extra: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 's1', templateId: 'full-body', startedAt: t0, endedAt: null, completed: false, deload: false,
  prescription: { templateName: 'Full Body', exercises: [squat] }, ...extra,
});
const set = (index: number, loadKg: number, reps: number): SetEntry => ({
  id: `set-${index}`, sessionId: 's1', templateExerciseId: 'sq', exerciseId: 'back-squat', index, type: 'working', loadKg, reps, committedAt: Date.now(), editedAt: null,
});
function detail(sets: SetEntry[] = [], history: { loadKg: number; reps: number }[] | null = [{ loadKg: 80, reps: 8 }, { loadKg: 80, reps: 8 }, { loadKg: 80, reps: 8 }]) {
  return {
    session: { ...session(), sets },
    exercises: [{
      templateExercise: squat,
      exercise: { id: 'back-squat', name: 'Back Squat', muscleGroup: 'quadriceps' as const, equipment: 'barbell' as const, bodyweight: false },
      bodyweight: false,
      progression: computeProgression(progressionPrescription(squat), history ? [{ id: 'old', sets: history.map((entry) => ({ type: 'working' as const, ...entry })) }] : []),
      sets,
    }],
  };
}

let client: QueryClient;
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
beforeEach(() => {
  // Only the service mocks: resetting everything would also wipe React Native's AppState mock.
  for (const fn of Object.values(service)) fn.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: Infinity }, mutations: { retry: false, networkMode: 'always', gcTime: Infinity } } });
  useActiveWorkout.getState().reset();
  undoWindow.clear();
});
afterEach(() => { client.clear(); undoWindow.clear(); useActiveWorkout.getState().reset(); });

describe('useTodayTraining', () => {
  test('Start the next template, remember the session as active and return its id', async () => {
    service.readToday.mockResolvedValue({ active: null, next: { id: 'full-body', name: 'Full Body', exercises: [squat] } });
    service.startSession.mockResolvedValue(session());
    const { result } = await renderHook(() => useTodayTraining(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    expect(result.current.model).toMatchObject({ action: 'start', buttonLabel: 'Start', title: 'Full Body' });
    let id: string | null = null;
    await act(async () => { id = await result.current.open(); });
    expect(id).toBe('s1');
    expect(service.startSession).toHaveBeenCalledWith('full-body');
    expect(useActiveWorkout.getState()).toMatchObject({ activeSessionId: 's1', chosenExerciseId: null });
  });

  test('Resume returns the active session without starting another', async () => {
    service.readToday.mockResolvedValue({ active: { ...session(), sets: [set(0, 80, 8)] }, next: null });
    const { result } = await renderHook(() => useTodayTraining(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    expect(result.current.model).toMatchObject({ action: 'resume', detail: '1 set logged' });
    let id: string | null = null;
    await act(async () => { id = await result.current.open(); });
    expect(id).toBe('s1');
    expect(service.startSession).not.toHaveBeenCalled();
    expect(useActiveWorkout.getState().activeSessionId).toBe('s1');
  });

  test('a failed start surfaces calm text and returns nothing to navigate to', async () => {
    service.readToday.mockResolvedValue({ active: null, next: { id: 'full-body', name: 'Full Body', exercises: [squat] } });
    service.startSession.mockRejectedValue(new WorkoutsError('activeSessionExists'));
    const { result } = await renderHook(() => useTodayTraining(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    let id: string | null = 'x';
    await act(async () => { id = await result.current.open(); });
    expect(id).toBeNull();
    await waitFor(() => expect(result.current.errorText).toBe('A session is already in progress. Resume it or finish it first.'));
  });

  test('a read failure is an error model with retry', async () => {
    service.readToday.mockRejectedValueOnce(new WorkoutsError('readFailed')).mockResolvedValue({ active: null, next: null });
    const { result } = await renderHook(() => useTodayTraining(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('error'));
    await act(async () => { (result.current.model as { retry: () => void }).retry(); });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
  });
});

describe('useActiveSession', () => {
  const suggested: SetAnswer = { type: 'log', templateExerciseId: 'sq', setType: 'working', loadKg: 80, reps: 9 };
  const saved = { set: set(0, 80, 9), undo: { kind: 'deleteSet' as const, setId: 'set-0' } };
  const open = async () => {
    const { result } = await renderHook(() => useActiveSession('s1'), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    const chat = (): ChatViewModel => {
      if (result.current.model.status !== 'ready') throw new Error('not ready');
      return result.current.model.chat;
    };
    const answer = (given: Parameters<typeof result.current.actions.answer>[0]) => act(async () => { await result.current.actions.answer(given); });
    return { result, chat, answer };
  };
  /** Freezes the clock `ms` from now, so the double-tap guard doesn't depend on how fast the test runs. */
  const freeze = (ms = 0) => { const at = Date.now() + ms; jest.spyOn(Date, 'now').mockReturnValue(at); };
  /** A deliberate next tap, a second after the last one. */
  const next = async (tap: () => Promise<unknown>) => { freeze(1_000); await tap(); };
  afterEach(() => { jest.restoreAllMocks(); });

  test('one tap on the primary tile commits it, starts the rest, offers undo and refreshes', async () => {
    service.readSession.mockResolvedValue(detail());
    service.logSet.mockResolvedValue(saved);
    const { chat, answer } = await open();
    expect(chat().dock).toMatchObject({ primary: { label: '80 kg × 9', answer: suggested } });
    await answer(suggested);
    expect(service.logSet).toHaveBeenCalledWith({ sessionId: 's1', templateExerciseId: 'sq', type: 'working', loadKg: 80, reps: 9, durationMs: expect.any(Number) });
    expect(service.readSession.mock.calls.length).toBeGreaterThan(1);
    const store = useActiveWorkout.getState();
    expect(store.restSeconds).toBe(90);
    expect(store.restDeadline).not.toBeNull();
    expect(undoWindow.get()).toMatchObject({ label: 'Set logged', returnTo: 'sq', token: { kind: 'deleteSet', setId: 'set-0' } });
  });

  test('the measured set time follows D1: a set logged after the rest counts from the rest end', async () => {
    service.readSession.mockResolvedValue(detail());
    service.logSet.mockResolvedValue(saved);
    const { answer } = await open();
    const now = Date.now();
    await act(() => {
      useActiveWorkout.getState().setSetTimer({ actionableAt: now - 200_000, restEndedAt: null, firstTouchAt: null, backgrounded: [], backgroundedAt: null });
      useActiveWorkout.getState().startRest(now - 4_000, 90);
    });
    await answer(suggested);
    const { durationMs } = service.logSet.mock.calls[0][0];
    expect(durationMs).toBeGreaterThanOrEqual(3_900);
    expect(durationMs).toBeLessThan(6_000);
  });

  test('dismissing a rest that already ran out does not move the start of the set (D1)', async () => {
    service.readSession.mockResolvedValue(detail());
    const { result } = await open();
    freeze();
    const now = Date.now();
    await act(() => {
      useActiveWorkout.getState().setSetTimer({ actionableAt: now - 200_000, restEndedAt: null, firstTouchAt: null, backgrounded: [], backgroundedAt: null });
      useActiveWorkout.getState().startRest(now - 30_000, 90);
    });
    await act(() => result.current.actions.skipRest());
    expect(useActiveWorkout.getState()).toMatchObject({ restDeadline: null, setTimer: { restEndedAt: now - 30_000 } });
  });

  test('+30 s after the rest ran out gives 30 s from now, and the next set is timed from that rest (D1)', async () => {
    service.readSession.mockResolvedValue(detail());
    service.logSet.mockResolvedValue(saved);
    const { result, answer } = await open();
    freeze();
    const now = Date.now();
    await act(() => {
      useActiveWorkout.getState().setSetTimer({ actionableAt: now - 200_000, restEndedAt: null, firstTouchAt: now - 150_000, backgrounded: [], backgroundedAt: null });
      useActiveWorkout.getState().startRest(now - 45_000, 90);
    });
    await act(() => result.current.actions.addThirtySeconds());
    expect(useActiveWorkout.getState()).toMatchObject({ restDeadline: now + 30_000, restSeconds: 30, setTimer: { firstTouchAt: null } });
    freeze(33_000);
    await answer(suggested);
    expect(service.logSet).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 3_000 }));
  });

  test('after a relaunch the rest picks up from the last set; skipping it then sticks (TRN-3)', async () => {
    const last = { ...set(0, 80, 9), committedAt: Date.now() - 30_000 };
    service.readSession.mockResolvedValue(detail([last]));
    const { result } = await open();
    expect(useActiveWorkout.getState()).toMatchObject({ restDeadline: last.committedAt + 90_000, restSeconds: 90 });
    expect(result.current.model).toMatchObject({ rest: { deadlineMs: last.committedAt + 90_000, durationSeconds: 90 } });
    await act(() => result.current.actions.skipRest());
    service.readSession.mockResolvedValue(detail([{ ...last, reps: 8, editedAt: Date.now() }]));
    await act(async () => { await client.invalidateQueries({ queryKey: workoutKeys.all }); });
    await waitFor(() => expect(result.current.model).toMatchObject({ exercises: [{ sets: [{ reps: 8 }] }] }));
    expect(useActiveWorkout.getState().restDeadline).toBeNull();
  });

  test('opening a finished session starts no rest, however recent its last set', async () => {
    const recent = detail([set(0, 80, 9)]);
    service.readSession.mockResolvedValue({ ...recent, session: { ...recent.session, endedAt: Date.now(), completed: true } });
    await open();
    expect(useActiveWorkout.getState()).toMatchObject({ activeSessionId: null, restDeadline: null });
  });

  test('adding a set to a finished session commits it with undo, and leaves another active session alone (TRN-9)', async () => {
    const finished = detail([set(0, 80, 9)]);
    service.readSession.mockResolvedValue({ ...finished, session: { ...finished.session, endedAt: t0 + 3_600_000, completed: true } });
    service.logSet.mockResolvedValue({ set: set(1, 80, 9), undo: { kind: 'deleteSet', setId: 'set-1' } });
    const { result, chat, answer } = await open();
    await act(() => {
      const store = useActiveWorkout.getState();
      store.begin('other');
      store.chooseExercise('bp');
      store.setSetTimer({ actionableAt: 1, restEndedAt: null, firstTouchAt: null, backgrounded: [], backgroundedAt: null });
      store.startRest(5, 90);
    });
    const before = useActiveWorkout.getState();
    await act(() => result.current.actions.touch());
    await answer({ type: 'browse' });
    await next(() => answer({ type: 'enter', templateExerciseId: 'sq', setType: 'working' }));
    expect(chat().dock).toMatchObject({ kind: 'entry', form: { setId: null, loadKg: 80, reps: 9 } });
    const reads = service.readSession.mock.calls.length;
    await next(() => answer(suggested));
    expect(service.logSet).toHaveBeenCalledWith({ sessionId: 's1', templateExerciseId: 'sq', type: 'working', loadKg: 80, reps: 9, durationMs: 0 });
    expect(service.readSession.mock.calls.length).toBeGreaterThan(reads);
    expect(chat().dock).toMatchObject({ primary: { answer: { type: 'done' } } });
    expect(undoWindow.get()).toMatchObject({ label: 'Set logged', token: { kind: 'deleteSet', setId: 'set-1' } });
    expect(undoWindow.get()?.returnTo).toBeUndefined();
    expect(useActiveWorkout.getState()).toEqual(before);
    // Done takes the place of Log set, so the second tap of a double tap must not leave.
    expect(result.current.actions.canLeave()).toBe(false);
    freeze(1_000);
    expect(result.current.actions.canLeave()).toBe(true);
  });

  test('a double tap logs one set and cannot finish the session', async () => {
    service.readSession.mockResolvedValue(detail());
    service.logSet.mockResolvedValue(saved);
    const { result, answer } = await open();
    freeze();
    await act(async () => { await Promise.all([result.current.actions.answer(suggested), result.current.actions.answer(suggested)]); });
    await act(() => result.current.actions.touch());
    await answer(suggested);
    expect(service.logSet).toHaveBeenCalledTimes(1);
    expect(useActiveWorkout.getState().setTimer?.firstTouchAt).toBeNull();
    await act(async () => { expect(await result.current.actions.finish()).toBeNull(); });
    expect(service.finishSession).not.toHaveBeenCalled();
    freeze(1_000);
    await answer(suggested);
    expect(service.logSet).toHaveBeenCalledTimes(2);
  });

  test('a failed commit keeps the set with its values, and Try again saves it (DATA-2)', async () => {
    service.readSession.mockResolvedValue(detail());
    service.logSet.mockRejectedValueOnce(new WorkoutsError('writeFailed')).mockResolvedValueOnce(saved);
    const { result, chat, answer } = await open();
    await answer({ ...suggested, reps: 7 });
    expect(chat().dock).toMatchObject({ primary: { label: 'Try again', detail: '80 kg × 7', answer: { type: 'retry' } } });
    expect(result.current.errorText).toBe('Not saved. Nothing was changed. Try again.');
    expect(undoWindow.get()).toBeNull();
    expect(useActiveWorkout.getState().restDeadline).toBeNull();
    await next(() => answer({ type: 'retry' }));
    expect(service.logSet).toHaveBeenLastCalledWith(expect.objectContaining({ loadKg: 80, reps: 7 }));
    expect(chat().dock).toMatchObject({ primary: { label: '80 kg × 9' } });
    expect(result.current.errorText).toBeUndefined();
  });

  test('a failed set can be changed before it is retried, or dropped', async () => {
    service.readSession.mockResolvedValue(detail());
    service.logSet.mockRejectedValue(new WorkoutsError('writeFailed'));
    const { result, chat, answer } = await open();
    await answer({ ...suggested, loadKg: 82.5, reps: 7 });
    // Finishing waits, so the values are never dropped silently.
    await act(async () => { expect(await result.current.actions.finish()).toBeNull(); });
    expect(service.finishSession).not.toHaveBeenCalled();
    await next(() => answer({ type: 'enter', templateExerciseId: 'sq', setType: 'working' }));
    expect(chat().dock).toMatchObject({ kind: 'entry', form: { loadKg: 82.5, reps: 7 } });
    await next(() => answer({ type: 'back' }));
    expect(chat().dock).toMatchObject({ primary: { label: 'Try again' } });
    // The second tap of a double tap on Back lands on whatever tile is there now, and must not answer it.
    await answer({ type: 'discard' });
    expect(chat().dock).toMatchObject({ primary: { label: 'Try again' } });
    await next(() => answer({ type: 'discard' }));
    expect(chat().dock).toMatchObject({ primary: { label: '80 kg × 9' } });
  });

  test('changing a logged set is one edit; a failed edit keeps the form open', async () => {
    service.readSession.mockResolvedValue(detail([set(0, 80, 9)]));
    service.editSet.mockRejectedValueOnce(new WorkoutsError('writeFailed')).mockResolvedValueOnce({ set: set(0, 82.5, 9) });
    const { chat, answer } = await open();
    await answer({ type: 'edit', setId: 'set-0' });
    const save = { type: 'save', setId: 'set-0', setType: 'working', loadKg: 82.5, reps: 9 } as const;
    await next(() => answer(save));
    expect(chat().dock).toMatchObject({ kind: 'entry', form: { setId: 'set-0' } });
    await next(() => answer(save));
    expect(service.editSet).toHaveBeenLastCalledWith({ setId: 'set-0', type: 'working', loadKg: 82.5, reps: 9 });
    expect(chat().dock).toMatchObject({ kind: 'tiles' });
  });

  test('delete offers undo; finish ends the active session and returns its id; +30 s and Skip drive the rest', async () => {
    service.readSession.mockResolvedValue(detail([set(0, 80, 9)]));
    service.deleteSet.mockResolvedValue({ undo: { kind: 'restoreSet', entry: set(0, 80, 9) } });
    service.finishSession.mockResolvedValue(session({ endedAt: t0 + 1, completed: true }));
    const { result, answer } = await open();
    await answer({ type: 'delete', setId: 'set-0' });
    expect(undoWindow.get()).toMatchObject({ label: 'Set deleted' });
    await act(() => { useActiveWorkout.getState().startRest(Date.now() + 90_000, 90); });
    await act(() => result.current.actions.addThirtySeconds());
    expect(useActiveWorkout.getState().restSeconds).toBe(120);
    await act(() => result.current.actions.skipRest());
    expect(useActiveWorkout.getState().restDeadline).toBeNull();
    let finished: string | null = null;
    freeze(1_000);
    await act(async () => { finished = await result.current.actions.finish(); });
    expect(finished).toBe('s1');
    expect(useActiveWorkout.getState().activeSessionId).toBeNull();
  });

  test('after the final set the chat offers the next exercise; choosing it restarts the set timer there', async () => {
    const bench: TemplateExercise = { id: 'bp', exerciseId: 'bench-press', workingSets: 3, repRange: { min: 6, max: 10 }, incrementKg: 2.5 };
    const base = detail([set(0, 80, 9), set(1, 80, 9), set(2, 80, 9)]);
    service.readSession.mockResolvedValue({
      session: { ...base.session, prescription: { templateName: 'Full Body', exercises: [squat, bench] } },
      exercises: [base.exercises[0], {
        ...base.exercises[0], templateExercise: bench, sets: [],
        exercise: { id: 'bench-press', name: 'Bench Press', muscleGroup: 'chest' as const, equipment: 'barbell' as const, bodyweight: false },
      }],
    });
    const { chat, answer } = await open();
    freeze();
    expect(chat().dock).toMatchObject({ primary: { label: 'Bench Press', answer: { type: 'choose', templateExerciseId: 'bp' } } });
    await answer({ type: 'skip', templateExerciseId: 'bp' });
    expect(chat().dock).toMatchObject({ primary: { answer: { type: 'finish' } } });
    const timer = { actionableAt: 1, restEndedAt: null, firstTouchAt: 2, backgrounded: [], backgroundedAt: null };
    await act(() => { useActiveWorkout.getState().setSetTimer(timer); });
    // The second tap of a double tap on Skip answers nothing.
    await answer({ type: 'choose', templateExerciseId: 'bp' });
    expect(chat().current?.name).toBe('Back Squat');
    freeze(1_000);
    await answer({ type: 'choose', templateExerciseId: 'bp' });
    expect(chat().current).toEqual({ name: 'Bench Press', setText: 'Set 1 of 3' });
    expect(useActiveWorkout.getState().setTimer).toMatchObject({ firstTouchAt: null });
    expect(useActiveWorkout.getState().setTimer?.actionableAt).toBeGreaterThan(1);
    // A double tap on the exercise must not also log its first set.
    await answer({ ...suggested, templateExerciseId: 'bp' });
    expect(service.logSet).not.toHaveBeenCalled();
  });

  test('a failed finish keeps the session active', async () => {
    service.readSession.mockResolvedValue(detail());
    service.finishSession.mockRejectedValue(new WorkoutsError('writeFailed'));
    const { result } = await open();
    let finished: string | null = 'x';
    await act(async () => { finished = await result.current.actions.finish(); });
    expect(finished).toBeNull();
    expect(useActiveWorkout.getState().activeSessionId).toBe('s1');
  });
});

describe('useUndo', () => {
  test('undo applies the inverse once and refreshes training reads', async () => {
    service.undo.mockResolvedValue(undefined);
    undoWindow.offer({ kind: 'deleteSet', setId: 'set-0' }, 'Set logged');
    const { result } = await renderHook(() => useUndo(), { wrapper });
    expect(result.current.offer?.label).toBe('Set logged');
    await client.prefetchQuery({ queryKey: workoutKeys.today, queryFn: async () => 1 });
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(service.undo).toHaveBeenCalledWith({ kind: 'deleteSet', setId: 'set-0' });
    expect(client.getQueryState(workoutKeys.today)?.isInvalidated).toBe(true);
    expect(undoWindow.get()).toBeNull();
    await act(async () => { expect(await result.current.undo()).toBe(false); });
  });

  test('undoing a set log returns to that exercise, even after the user moved on', async () => {
    service.undo.mockResolvedValue(undefined);
    useActiveWorkout.getState().chooseExercise('bp');
    undoWindow.offer({ kind: 'deleteSet', setId: 'set-2' }, 'Set logged', Date.now(), 'sq');
    const { result } = await renderHook(() => useUndo(), { wrapper });
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(useActiveWorkout.getState().chosenExerciseId).toBe('sq');
  });

  test('undoing a set log ends the rest it started, and leaves another session’s rest alone (TRN-7)', async () => {
    service.undo.mockResolvedValue(undefined);
    const store = useActiveWorkout.getState();
    store.begin('s1');
    store.startRest(Date.now() + 90_000, 90);
    const { result } = await renderHook(() => useUndo(), { wrapper });
    // A set added to a finished session has nothing to return to.
    await act(async () => { undoWindow.offer({ kind: 'deleteSet', setId: 'old' }, 'Set logged'); });
    await act(async () => { await result.current.undo(); });
    expect(useActiveWorkout.getState().restDeadline).not.toBeNull();
    service.undo.mockRejectedValueOnce(new WorkoutsError('writeFailed'));
    await act(async () => { undoWindow.offer({ kind: 'deleteSet', setId: 'set-1' }, 'Set logged', Date.now(), 'sq'); });
    await act(async () => { expect(await result.current.undo()).toBe(false); });
    expect(useActiveWorkout.getState().restDeadline).not.toBeNull();
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(useActiveWorkout.getState()).toMatchObject({ activeSessionId: 's1', chosenExerciseId: 'sq', restDeadline: null, restSeconds: null });
  });

  test('restoring a deleted active session makes it active again', async () => {
    service.undo.mockResolvedValue(undefined);
    undoWindow.offer({ kind: 'restoreSession', session: session(), sets: [] }, 'Session deleted');
    const { result } = await renderHook(() => useUndo(), { wrapper });
    await act(async () => { await result.current.undo(); });
    expect(useActiveWorkout.getState().activeSessionId).toBe('s1');
  });
});

describe('summary, program editor and settings', () => {
  test('a missing session is reported as missing, not as an error', async () => {
    service.readSummary.mockRejectedValue(new WorkoutsError('notFound'));
    const { result } = await renderHook(() => useSessionSummary('gone'), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('missing'));
  });

  const program = { versionNumber: 3, createdAt: t0, state: { weeklySessionTarget: 3, trainingProgram: { rotation: [{ id: 'full-body', name: 'Full Body', exercises: [squat] }] } } };

  test('saving an invalid draft never reaches the service; a valid save invalidates plan and training reads', async () => {
    service.readProgram.mockResolvedValue(program as never);
    service.saveProgram.mockResolvedValue({ version: { number: 4 } as never, changedFields: ['weeklySessionTarget'] });
    const { result } = await renderHook(() => useProgramEditor(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    expect(result.current.model).toMatchObject({ versionLabel: 'Plan v3', draft: { weeklySessionTarget: 3 } });
    const draft = (result.current.model as { draft: Parameters<typeof result.current.save>[0] }).draft;
    let outcome: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => { outcome = await result.current.save({ ...draft, weeklySessionTarget: 9 }); });
    expect(outcome).toMatchObject({ saved: false, validation: { valid: false } });
    expect(service.saveProgram).not.toHaveBeenCalled();
    await client.prefetchQuery({ queryKey: planKeys.current, queryFn: async () => 1 });
    await act(async () => { outcome = await result.current.save({ ...draft, weeklySessionTarget: 4 }); });
    expect(outcome).toEqual({ saved: true, changed: true });
    expect(client.getQueryState(planKeys.current)?.isInvalidated).toBe(true);
  });

  test('a failed save is not saved and says so', async () => {
    service.readProgram.mockResolvedValue(program as never);
    service.saveProgram.mockRejectedValue(new WorkoutsError('writeFailed'));
    const { result } = await renderHook(() => useProgramEditor(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    const draft = (result.current.model as { draft: Parameters<typeof result.current.save>[0] }).draft;
    await act(async () => { expect(await result.current.save({ ...draft, weeklySessionTarget: 4 })).toEqual({ saved: false, validation: null }); });
    await waitFor(() => expect(result.current.errorText).toBe('Not saved. Nothing was changed. Try again.'));
  });

  test('Settings rows show the target and program, and the target saves through the service', async () => {
    service.readProgram.mockResolvedValue(program as never);
    service.saveProgram.mockResolvedValue({ version: null, changedFields: [] });
    const { result } = await renderHook(() => useTrainingSettings(), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
    expect(result.current.model).toMatchObject({ weeklyTarget: 3, weeklyTargetText: '3 sessions', programText: 'Full Body · 1 exercise' });
    await act(async () => { expect(await result.current.setWeeklyTarget(4)).toBe(true); });
    expect(service.saveProgram).toHaveBeenCalledWith({ weeklySessionTarget: 4 });
  });
});
