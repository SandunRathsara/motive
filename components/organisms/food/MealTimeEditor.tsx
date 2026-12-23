import { useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import type { FoodReviewActions, MealTimeViewModel } from '@/features/food/food.types';
import { ChoiceChips } from '@/components/molecules/ChoiceChips';
import { DayStepper } from '@/components/molecules/DayStepper';

/** Remounted when the stored time changes. A refused time keeps its text; the screen's error line says why. */
function TimeField({ timeText, onSet }: { timeText: string; onSet: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState(timeText);
  const apply = () => { Keyboard.dismiss(); void onSet(text.trim()); };
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <TextInput testID="meal-time-text" accessibilityLabel="Meal time" accessibilityHint="24-hour time, like 13:05" keyboardType="numbers-and-punctuation"
        value={text} onChangeText={setText} selectTextOnFocus maxLength={5} returnKeyType="done" onSubmitEditing={apply}
        className="min-h-14 min-w-[120px] flex-1 rounded-sm border border-line bg-surface-2 px-4 py-3 text-lg text-text" />
      <Pressable testID="meal-time-set" accessibilityRole="button" accessibilityLabel="Set time" onPress={apply}
        className="min-h-14 min-w-[44px] items-center justify-center rounded-md border border-line bg-surface-2 px-4 active:opacity-70">
        <Text className="text-base font-semibold text-text">Set time</Text>
      </Pressable>
    </View>
  );
}

/** Meal Slot, day and time (FOOD-8). One line until it needs changing, because the guess is usually right. */
export function MealTimeEditor({ meal, actions }: {
  meal: MealTimeViewModel;
  actions: Pick<FoodReviewActions, 'setSlot' | 'shiftDay' | 'setTime'>;
}) {
  const [open, setOpen] = useState(false);
  const slotLabel = meal.slotOptions.find(({ value }) => value === meal.slot)?.label ?? '';
  const summary = `${slotLabel} · ${meal.dateText} · ${meal.timeText}`;
  return (
    <View className="gap-3 rounded-md bg-surface px-4 py-2">
      <View className="flex-row flex-wrap items-center gap-x-4">
        <Text testID="meal-time-summary" className="min-w-[180px] flex-1 text-base text-text">{summary}</Text>
        <Pressable testID="meal-time-change" accessibilityRole="button" accessibilityLabel={open ? 'Close meal time' : 'Change meal time'} accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)} className="min-h-14 min-w-[44px] items-center justify-center active:opacity-70">
          <Text className="text-base text-info">{open ? 'Close' : 'Change'}</Text>
        </Pressable>
      </View>
      {meal.countsOnText !== null && <Text className="text-base text-muted">{meal.countsOnText}</Text>}
      {open && <View className="gap-3 pb-2">
        <ChoiceChips label="Meal" options={meal.slotOptions} value={meal.slot} onChange={actions.setSlot} />
        <DayStepper title={meal.dateText} onPrevious={() => actions.shiftDay(-1)} onNext={meal.canGoLater ? () => actions.shiftDay(1) : null} />
        <TimeField key={meal.timeText} timeText={meal.timeText} onSet={actions.setTime} />
      </View>}
    </View>
  );
}
