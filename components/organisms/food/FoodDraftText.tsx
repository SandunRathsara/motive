import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { FoodReviewContent } from '@/features/food/food.types';
import { SentenceField } from './SentenceField';

/**
 * The owner's own words for this meal. While editable, a change sends the meal again (FOOD-2). An open edit outlives
 * `canEditText`, so recognition finishing meanwhile never loses what was typed.
 */
export function FoodDraftText({ content, onEdit }: {
  content: Pick<FoodReviewContent, 'captureType' | 'originalText' | 'describedText' | 'canEditText'>;
  onEdit: (text: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const { captureType, originalText, describedText, canEditText } = content;
  // Edits replace the owner's last words: the added description once there is one.
  const current = describedText ?? originalText;
  const noun = describedText !== null ? 'description' : captureType === 'photo' ? 'caption' : 'sentence';
  const editLabel = current === null ? `Add a ${noun}` : `Edit ${noun}`;
  if (originalText === null && describedText === null && !canEditText && !editing) return null;
  const save = async (text: string) => {
    const saved = await onEdit(text);
    if (saved) setEditing(false);
    return saved;
  };
  return (
    <View className="gap-2">
      {originalText !== null && (describedText !== null || !editing) && <Text selectable className="text-base text-text">“{originalText}”</Text>}
      {describedText !== null && !editing && <Text selectable className="text-base text-text">“{describedText}”</Text>}
      {editing && !canEditText && <Text className="text-base text-muted">Recognition has finished. Saving sends the meal again and replaces any items found.</Text>}
      {editing && <SentenceField testID="food-edit-text" label={editLabel} sendLabel="Save" initialText={current ?? ''} autoFocus onSubmit={save} />}
      {(canEditText || editing) && <Pressable testID="food-edit" accessibilityRole="button" accessibilityLabel={editing ? 'Cancel editing' : editLabel} accessibilityState={{ expanded: editing }}
        onPress={() => setEditing(!editing)} className="min-h-[44px] min-w-[44px] justify-center self-start active:opacity-70">
        <Text className="text-base text-info">{editing ? 'Cancel editing' : editLabel}</Text>
      </Pressable>}
    </View>
  );
}
