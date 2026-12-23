import { View } from 'react-native';
import type { ChatAnswer, DockPrompt } from '@/features/workouts';
import { TileDock } from '@/components/molecules/TileDock';
import { SetEntry } from './SetEntry';

/** The answers to the chat's current question: tiles, or weight and reps together. */
export function SessionDock({ dock, busy, onAnswer }: { dock: DockPrompt; busy: boolean; onAnswer: (answer: ChatAnswer) => void }) {
  if (dock.kind === 'tiles') {
    return <TileDock primary={dock.primary} tiles={dock.tiles} disabled={busy} onPress={(tile) => onAnswer(tile.answer)} />;
  }
  const { setId, templateExerciseId } = dock.form;
  return (
    <SetEntry key={dock.key} form={dock.form} tiles={dock.tiles} busy={busy} onTile={(tile) => onAnswer(tile.answer)}
      onSave={({ type: setType, loadKg, reps }) => onAnswer(setId
        ? { type: 'save', setId, setType, loadKg, reps }
        : { type: 'log', templateExerciseId, setType, loadKg, reps })}
      onDelete={() => { if (setId) onAnswer({ type: 'delete', setId }); }} />
  );
}
