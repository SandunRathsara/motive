import { useCallback, useSyncExternalStore } from 'react';
import { useMutation } from '@tanstack/react-query';
import { foodErrorText } from '../food.view-models';
import { foodUndo } from '../food.undo';

/** The one food undo toast (UX-12): confirm, discard and entry delete, 5 s, no dialog. */
export function useFoodUndo() {
  const offer = useSyncExternalStore(foodUndo.subscribe, foodUndo.get, foodUndo.get);
  const { mutate, error } = useMutation({ mutationKey: ['food', 'undo'], mutationFn: () => foodUndo.undo() });
  return { offer, undo: useCallback(() => mutate(), [mutate]), errorText: foodErrorText(error) ?? undefined };
}
