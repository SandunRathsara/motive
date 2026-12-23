import { Pressable, Text, View } from 'react-native';
import type { TodayIntakeViewModel } from '@/features/food/food.types';
import { ActionButton } from '@/components/atoms/ActionButton';
import { IntakeSummary } from '@/components/organisms/food/IntakeSummary';

/** Today's intake (TODAY-1, TODAY-4): confirmed entries only, plus what is still waiting for review. */
export function TodayIntake({ model, onOpenKcal, onOpenFuel, onOpenDay, onAddFood }: {
  model: TodayIntakeViewModel;
  onOpenKcal: () => void;
  onOpenFuel: () => void;
  /** Yesterday's numbers open that day in Fuel. */
  onOpenDay: (day: string) => void;
  onAddFood: () => void;
}) {
  return (
    <View className="gap-4 rounded-lg border border-line-soft bg-surface p-6">
      <Text accessibilityRole="header" className="text-xl font-semibold text-text">Food</Text>
      {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your food…</Text>}
      {model.status === 'error' && <>
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your food. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </>}
      {model.status === 'ready' && <>
        {model.empty
          ? <Pressable testID="today-yesterday" accessibilityRole="button" accessibilityLabel={model.yesterdayText} accessibilityHint="Opens yesterday in Fuel"
            onPress={() => onOpenDay(model.yesterdayDay)} className="min-h-14 min-w-[44px] justify-center active:opacity-70">
            <Text className="text-lg text-muted">{model.yesterdayText}</Text>
          </Pressable>
          : <IntakeSummary intake={model.intake} onOpenKcal={onOpenKcal} onOpenProtein={onOpenFuel} />}
        {model.todayPendingText !== null && <Text className="text-base text-muted">{model.todayPendingText}</Text>}
        {model.reviewText !== null && <Pressable testID="meals-to-review" accessibilityRole="button" accessibilityLabel={model.reviewText}
          accessibilityHint="Opens Fuel" onPress={onOpenFuel}
          className="min-h-14 min-w-[44px] flex-row items-center gap-3 rounded-md border border-line bg-surface-2 px-4 py-3 active:opacity-70">
          <Text className="flex-1 text-lg text-text">{model.reviewText}</Text>
          <Text accessibilityElementsHidden importantForAccessibility="no" className="text-xl text-muted">›</Text>
        </Pressable>}
        {model.empty && <ActionButton testID="today-log-food" label="Log food" variant="secondary" onPress={onAddFood} />}
      </>}
    </View>
  );
}
