import { Pressable, Text, View } from 'react-native';
import type { FoodEntryRowViewModel } from '@/features/food/food.types';
import type { EscalationAction } from '@/features/safety';
import { EscalationCard } from '@/components/organisms/safety/EscalationCard';

/** One confirmed Food Entry in the Fuel day view (FOOD-11). */
export function FoodEntryRow({ row, onOpen, onSafetyAction }: {
  row: FoodEntryRowViewModel;
  onOpen: () => void;
  onSafetyAction: (action: EscalationAction) => void;
}) {
  return (
    <View className="gap-2 rounded-md bg-surface p-4">
      {row.safetyCard && <EscalationCard model={row.safetyCard} onAction={onSafetyAction} />}
      <Pressable testID="food-entry-row" accessibilityRole="button" accessibilityLabel={row.accessibilityLabel} accessibilityHint="Opens this meal"
        onPress={onOpen} className="min-h-14 min-w-[44px] justify-center gap-1 active:opacity-70">
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
          <Text numberOfLines={3} className="shrink text-lg text-text">{row.title}</Text>
          <Text className="text-base text-muted">{row.timeText}</Text>
        </View>
        <Text className="text-base text-muted">{row.kcalText} · protein {row.proteinText} · {row.itemsText}</Text>
      </Pressable>
    </View>
  );
}
