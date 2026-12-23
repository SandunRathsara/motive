import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppStateStatus } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useActiveWorkout } from '@/store/active-workout';
import { workoutService, type EditSetInput, type LogSetInput } from '../services/workout-service';
import { buildChat, type ActiveSessionViewModel, type ChatAnswer, type ChatFocus, type PendingSet } from '../workouts.chat';
import { defaultRestSeconds } from '../workouts.history';
import { buildActiveSession } from '../workouts.session-view';
import { armSetTimer, backgroundSetTimer, endRest, foregroundSetTimer, reofferSet, setLoggingDurationMs, touchSetTimer } from '../workouts.timing';
import { undoWindow } from '../workouts.undo';
import { workoutErrorText } from '../workouts.view-models';
import { workoutKeys } from './query-keys';
import { beginActiveSession } from './session-runtime';
import { useAppStateChange, useDeleteSession, useRefreshWorkouts } from './shared';

type InSessionAnswer = Exclude<ChatAnswer, { type: 'finish' } | { type: 'done' }>;

export interface ActiveSessionActions {
  /** Any touch on the thread or dock: the first one after a commit starts the set timer during rest (D1). */
  touch(): void;
  /** Everything the chat can be told, except what the route pairs with navigation. */
  answer(answer: InSessionAnswer): Promise<void>;
  /** Whether Done may leave now: not mid-commit, nor on the second tap of a double tap on Log set. */
  canLeave(): boolean;
  /** Resolves to the finished session id for navigating to the summary, or null when not saved. */
  finish(): Promise<string | null>;
  deleteSession(): Promise<boolean>;
  addThirtySeconds(): void;
  skipRest(): void;
}

/** Every answer puts new tiles where the last ones were, so the second tap of a double tap answers nothing. */
const doubleTapMs = 400;

// Backgrounded time is excluded from the set timer (D1).
function onAppStateChange(state: AppStateStatus) {
  const store = useActiveWorkout.getState();
  if (!store.setTimer) return;
  store.setSetTimer(state === 'active' ? foregroundSetTimer(store.setTimer, Date.now()) : backgroundSetTimer(store.setTimer, Date.now()));
}

/** How long the owner took for this set, per D1: from when the set tile became actionable, not counting rest. */
function measureSetDuration(tappedAt: number): number {
  const store = useActiveWorkout.getState();
  return setLoggingDurationMs(store.setTimer ?? armSetTimer(tappedAt), tappedAt, store.restDeadline);
}

/** S3: the active session as a chat (also used to correct a finished one, G9), with rest and undo. */
export function useActiveSession(sessionId: string) {
  const query = useQuery({ queryKey: workoutKeys.session(sessionId), queryFn: () => workoutService.readSession(sessionId) });
  const chosenExerciseId = useActiveWorkout((state) => state.chosenExerciseId);
  const restDeadline = useActiveWorkout((state) => state.restDeadline);
  const restSeconds = useActiveWorkout((state) => state.restSeconds);
  const [skippedIds, setSkippedIds] = useState<readonly string[]>([]);
  const [focus, setFocus] = useState<ChatFocus | null>(null);
  const [pending, setPending] = useState<PendingSet | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  // Refs, not state: two taps can arrive before a render. One commit runs at a time.
  const committing = useRef(false);
  const answeredAt = useRef(-Infinity);

  const detail = query.data;
  const isActive = detail?.session.endedAt === null;
  useEffect(() => {
    if (detail && detail.session.endedAt === null) beginActiveSession(detail.session);
  }, [detail?.session.id, detail?.session.endedAt, detail]);

  useAppStateChange(onAppStateChange);

  const refresh = useRefreshWorkouts();
  const logMutation = useMutation({ mutationKey: workoutKeys.logSet, mutationFn: (input: LogSetInput) => workoutService.logSet(input), onSuccess: refresh });
  const editMutation = useMutation({ mutationKey: workoutKeys.editSet, mutationFn: (input: EditSetInput) => workoutService.editSet(input), onSuccess: refresh });
  const deleteSetMutation = useMutation({ mutationKey: workoutKeys.deleteSet, mutationFn: (setId: string) => workoutService.deleteSet(setId), onSuccess: refresh });
  const finishMutation = useMutation({ mutationKey: workoutKeys.finishSession, mutationFn: () => workoutService.finishSession(sessionId), onSuccess: refresh });
  const deleteSessionMutation = useDeleteSession();

  const content = useMemo(() => {
    if (!detail) return null;
    const rest = restDeadline !== null && restSeconds !== null ? { deadlineMs: restDeadline, durationSeconds: restSeconds } : null;
    const session = buildActiveSession(detail, rest);
    return { ...session, chat: buildChat(session, { chosenExerciseId, skippedIds, focus, pending }) };
  }, [detail, restDeadline, restSeconds, chosenExerciseId, skippedIds, focus, pending]);
  const model: ActiveSessionViewModel = content ? { status: 'ready', ...content }
    : query.isError ? { status: 'error', retry: () => { void query.refetch(); } } : { status: 'loading' };

  const attempt = useCallback(async <T,>(work: () => Promise<T>): Promise<T | null> => {
    committing.current = true;
    setFailure(null);
    try {
      const result = await work();
      committing.current = false;
      return result;
    } catch (error) {
      committing.current = false;
      setFailure(error);
      return null;
    }
  }, []);

  const isDoubleTap = () => Date.now() - answeredAt.current < doubleTapMs;

  async function log({ templateExerciseId, setType, loadKg, reps }: Omit<PendingSet, 'status'>) {
    if (!detail) return;
    const values = { templateExerciseId, setType, loadKg, reps };
    // The set timer, the rest and the chosen exercise belong to the active session, which may be another one.
    const durationMs = isActive ? measureSetDuration(Date.now()) : 0;
    setPending({ ...values, status: 'saving' });
    const result = await attempt(() => logMutation.mutateAsync({ sessionId, templateExerciseId, type: setType, loadKg, reps, durationMs }));
    setFocus(null);
    // Kept with its values, so Try again and Change it lose nothing (DATA-2).
    if (!result) { setPending({ ...values, status: 'failed' }); return; }
    setPending(null);
    if (!isActive) { undoWindow.offer(result.undo, 'Set logged'); return; }
    const { committedAt } = result.set;
    const seconds = content?.exercises.find((exercise) => exercise.templateExerciseId === templateExerciseId)?.restSeconds ?? defaultRestSeconds;
    const store = useActiveWorkout.getState();
    store.startRest(committedAt + seconds * 1000, seconds);
    store.setSetTimer(armSetTimer(committedAt));
    undoWindow.offer(result.undo, 'Set logged', Date.now(), templateExerciseId);
  }

  const open = (next: ChatFocus | null) => { setFailure(null); setFocus(next); };

  async function respond(answer: InSessionAnswer): Promise<void> {
    switch (answer.type) {
      case 'log': return log(answer);
      case 'retry': return pending ? log(pending) : undefined;
      case 'discard': setFailure(null); setPending(null); return undefined;
      case 'enter': return open({ kind: 'enter', templateExerciseId: answer.templateExerciseId, setType: answer.setType });
      case 'edit': return open({ kind: 'edit', setId: answer.setId });
      case 'browse': return open({ kind: 'browse', from: answer.from });
      case 'back': return open(null);
      case 'choose': {
        const store = useActiveWorkout.getState();
        store.chooseExercise(answer.templateExerciseId);
        if (store.setTimer) store.setSetTimer(reofferSet(store.setTimer, Date.now()));
        setSkippedIds((ids) => ids.filter((id) => id !== answer.templateExerciseId));
        return open(null);
      }
      case 'skip': setSkippedIds((ids) => [...ids, answer.templateExerciseId]); return undefined;
      case 'save': {
        const { setId, setType, loadKg, reps } = answer;
        if (!await attempt(() => editMutation.mutateAsync({ setId, type: setType, loadKg, reps }))) return undefined;
        return open(null);
      }
      case 'delete': {
        const result = await attempt(() => deleteSetMutation.mutateAsync(answer.setId));
        if (!result) return undefined;
        undoWindow.offer(result.undo, 'Set deleted');
        return open(null);
      }
    }
  }

  const actions: ActiveSessionActions = {
    touch() {
      if (!isActive) return;
      const store = useActiveWorkout.getState();
      // The second tap of a double tap is not the start of the next set.
      if (store.setTimer && !isDoubleTap()) store.setSetTimer(touchSetTimer(store.setTimer, Date.now()));
    },
    async answer(answer) {
      if (committing.current || isDoubleTap()) return;
      await respond(answer);
      answeredAt.current = Date.now();
    },
    canLeave: () => !committing.current && !isDoubleTap(),
    async finish() {
      if (committing.current || isDoubleTap()) return null;
      // Finishing would drop the values of a set that isn't saved, so that question is settled first (DATA-2).
      if (pending) { setFocus(null); return null; }
      const finished = await attempt(() => finishMutation.mutateAsync());
      if (!finished) return null;
      useActiveWorkout.getState().end();
      return finished.id;
    },
    async deleteSession() {
      if (committing.current) return false;
      return (await attempt(() => deleteSessionMutation.mutateAsync(sessionId))) !== null;
    },
    addThirtySeconds() {
      const store = useActiveWorkout.getState();
      const now = Date.now();
      // The rest had run out and starts again, so touches before this one are not the start of the next set (D1).
      if (store.setTimer && store.restDeadline !== null && now >= store.restDeadline) store.setSetTimer(reofferSet(store.setTimer, now));
      store.addRest(30_000, now);
    },
    skipRest() {
      const store = useActiveWorkout.getState();
      // Dismissing a rest that already ran out: it ended at its deadline, not now (D1).
      if (store.setTimer) store.setSetTimer(endRest(store.setTimer, Math.min(Date.now(), store.restDeadline ?? Infinity)));
      store.skipRest();
    },
  };

  return { model, actions, errorText: workoutErrorText(failure) };
}
