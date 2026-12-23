import { useEffect } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import type { FoodProgressViewModel } from '@/features/food/food.types';
import { ActionButton } from '@/components/atoms/ActionButton';

/** What a saved draft is waiting for (FOOD-2, FOOD-7). Every change is announced, because nobody has to watch it. */
export function FoodProgressCard({ progress, onRetry, onEnableRecognition }: {
  progress: FoodProgressViewModel;
  onRetry: () => void;
  onEnableRecognition: () => void;
}) {
  const { title, detail, action } = progress;
  useEffect(() => { AccessibilityInfo.announceForAccessibility(`${title}. ${detail}`); }, [title, detail]);
  return (
    <View testID="food-progress" className="gap-3 rounded-md border border-line bg-surface p-4">
      <Text accessibilityRole="header" className="text-xl font-semibold text-text">{title}</Text>
      <Text className="text-base text-muted">{detail}</Text>
      {action === 'retry' && <ActionButton testID="food-retry" label="Retry" variant="secondary" onPress={onRetry} />}
      {action === 'enableRecognition' && <ActionButton testID="food-enable" label="Enable recognition" variant="secondary" onPress={onEnableRecognition} />}
    </View>
  );
}
