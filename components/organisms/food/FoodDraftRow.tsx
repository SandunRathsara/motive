import { Pressable, Text, View } from 'react-native';
import type { FoodDraftRowViewModel } from '@/features/food/food.types';
import type { EscalationAction } from '@/features/safety';
import { EscalationCard } from '@/components/organisms/safety/EscalationCard';

function RowAction({ label, meal, testID, destructive = false, onPress }: {
  label: string; meal: string; testID: string; destructive?: boolean; onPress: () => void;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={meal} onPress={onPress}
      className="min-h-14 min-w-[44px] justify-center px-2 active:opacity-70">
      <Text className={`text-base font-semibold ${destructive ? 'text-danger' : 'text-accent'}`}>{label}</Text>
    </Pressable>
  );
}

/** A saved meal that isn't counted yet (FOOD-2). Its state is always in words; Discard is one tap with an undo. */
export function FoodDraftRow({ row, onOpen, onRetry, onEnable, onDiscard, onSafetyAction }: {
  row: FoodDraftRowViewModel;
  onOpen: () => void;
  onRetry: () => void;
  onEnable: () => void;
  onDiscard: () => void;
  onSafetyAction: (action: EscalationAction) => void;
}) {
  return (
    <View className="gap-2 rounded-md border border-line bg-surface p-4">
      {row.safetyCard && <EscalationCard model={row.safetyCard} onAction={onSafetyAction} />}
      <Pressable testID="food-draft-row" accessibilityRole="button" accessibilityHint="Opens this meal" onPress={onOpen}
        accessibilityLabel={[row.title, row.timeText, row.statusText, row.detail].filter(Boolean).join(', ')}
        className="min-h-14 min-w-[44px] justify-center gap-1 active:opacity-70">
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
          <Text numberOfLines={3} className="shrink text-lg font-semibold text-text">{row.title}</Text>
          <Text className="text-base text-muted">{row.timeText}</Text>
        </View>
        <Text className="text-base text-text">{row.statusText}</Text>
        {row.detail !== null && <Text className="text-base text-muted">{row.detail}</Text>}
      </Pressable>
      <View className="flex-row flex-wrap justify-between gap-x-3 border-t border-line-soft">
        {row.action === 'retry' && <RowAction label="Retry" meal={row.title} testID="food-draft-retry" onPress={onRetry} />}
        {row.action === 'enableRecognition' && <RowAction label="Enable recognition" meal={row.title} testID="food-draft-enable" onPress={onEnable} />}
        <RowAction label="Discard" meal={row.title} testID="food-draft-discard" destructive onPress={onDiscard} />
      </View>
    </View>
  );
}
