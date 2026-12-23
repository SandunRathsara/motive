import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { planKeys } from '@/features/plan';
import { useActiveWorkout } from '@/store/active-workout';
import { workoutService, type WorkoutService } from '../services/workout-service';
import { WorkoutsError } from '../workouts.errors';
import { undoWindow } from '../workouts.undo';
import { workoutErrorText } from '../workouts.view-models';
import { workoutKeys } from './query-keys';
import { beginActiveSession } from './session-runtime';

/** Subscribes to app foreground/background changes; pass a stable listener (module function or `useCallback`). */
export function useAppStateChange(listener: (state: AppStateStatus) => void) {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', listener);
    return () => subscription.remove();
  }, [listener]);
}

/** Marks every training read stale after a write. */
export function useRefreshWorkouts() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: workoutKeys.all }), [client]);
}

/**
 * Starts a session from a template and makes it the active one. `activeSessionId` is what the screen last read
 * (undefined while unknown): each tab keeps its own failed start, so its message goes once a session starts or ends elsewhere.
 */
export function useStartSession(activeSessionId: string | null | undefined) {
  const refresh = useRefreshWorkouts();
  const { mutateAsync, isPending, error, reset } = useMutation({
    mutationKey: workoutKeys.startSession,
    mutationFn: (templateId: string) => workoutService.startSession(templateId),
    onSuccess: async (session) => { beginActiveSession(session); await refresh(); },
    // "Resume it" needs the session it is about on screen.
    onError: refresh,
  });
  const lastActiveId = useRef(activeSessionId);
  useEffect(() => {
    if (activeSessionId === undefined || activeSessionId === lastActiveId.current) return;
    // The session that a refused start is about may only now be on screen; that message lasts until it ends.
    const stillTrue = activeSessionId !== null && error instanceof WorkoutsError && error.code === 'activeSessionExists';
    if (lastActiveId.current !== undefined && error && !stillTrue) reset();
    lastActiveId.current = activeSessionId;
  }, [activeSessionId, error, reset]);
  return { start: mutateAsync, starting: isPending, errorText: workoutErrorText(error) };
}

/** Deletes a session, ends it if it was the active one, and offers the undo toast. */
export function useDeleteSession() {
  const refresh = useRefreshWorkouts();
  return useMutation({
    mutationKey: workoutKeys.deleteSession,
    mutationFn: (sessionId: string) => workoutService.deleteSession(sessionId),
    onSuccess: async (result, sessionId) => {
      if (useActiveWorkout.getState().activeSessionId === sessionId) useActiveWorkout.getState().end();
      undoWindow.offer(result.undo, 'Session deleted');
      await refresh();
    },
  });
}

/** The current Training Program and weekly target (read from the latest Plan Version). */
export function useProgramQuery() {
  return useQuery({ queryKey: workoutKeys.program, queryFn: () => workoutService.readProgram() });
}

/** One Save is one *Your edit* Plan Version; plan reads are refreshed along with training reads. */
export function useSaveProgram() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: workoutKeys.saveProgram,
    mutationFn: (changes: Parameters<WorkoutService['saveProgram']>[0]) => workoutService.saveProgram(changes),
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: workoutKeys.all }), client.invalidateQueries({ queryKey: planKeys.all })]);
    },
  });
}
