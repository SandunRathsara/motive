import { useCallback, useSyncExternalStore } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useActiveWorkout } from '@/store/active-workout';
import { workoutService } from '../services/workout-service';
import { armSetTimer } from '../workouts.timing';
import { undoWindow, type UndoOffer } from '../workouts.undo';
import { workoutErrorText } from '../workouts.view-models';
import { beginActiveSession } from './session-runtime';
import { workoutKeys } from './query-keys';

/** The one shared undo toast (D2): 5 s, no dialog. Screens render `offer` when present. */
export function useUndo() {
  const client = useQueryClient();
  const offer = useSyncExternalStore(undoWindow.subscribe, undoWindow.get, undoWindow.get);
  const mutation = useMutation({
    mutationKey: workoutKeys.undo,
    mutationFn: (current: UndoOffer) => workoutService.undo(current.token),
    onSuccess: async (_result, current) => {
      if (current.token.kind === 'restoreSession' && current.token.session.endedAt === null) beginActiveSession({ ...current.token.session, sets: current.token.sets });
      // Only a set logged in the active session has a `returnTo`. Its rest goes with it (TRN-7), and the set is offered afresh.
      if (current.returnTo) {
        const store = useActiveWorkout.getState();
        store.chooseExercise(current.returnTo);
        store.skipRest();
        store.setSetTimer(armSetTimer(Date.now()));
      }
      await client.invalidateQueries({ queryKey: workoutKeys.all });
    },
  });
  const undo = useCallback(async (): Promise<boolean> => {
    const current = undoWindow.get();
    if (!current) return false;
    undoWindow.clear();
    try { await mutation.mutateAsync(current); return true; } catch (error) { undoWindow.fail(current, error); return false; }
  }, [mutation]);
  return { offer, undo, dismiss: undoWindow.clear, errorText: workoutErrorText(offer?.error) };
}
