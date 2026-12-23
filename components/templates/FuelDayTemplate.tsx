import type { ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { FuelDayContent, FuelDayViewModel } from '@/features/food/food.types';
import type { EscalationAction } from '@/features/safety';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { DayStepper } from '@/components/molecules/DayStepper';
import { FoodDraftRow } from '@/components/organisms/food/FoodDraftRow';
import { FoodEntryRow } from '@/components/organisms/food/FoodEntryRow';
import { IntakeSummary } from '@/components/organisms/food/IntakeSummary';

interface FuelDayHandlers {
  onOpenDay: (day: string) => void;
  onOpenKcal: () => void;
  onOpenDraft: (id: string) => void;
  onOpenEntry: (id: string) => void;
  onRetry: (id: string) => void;
  onEnable: () => void;
  onDiscard: (id: string) => void;
  onDraftSafety: (id: string, action: EscalationAction) => void;
  onEntrySafety: (id: string, action: EscalationAction) => void;
}

function FuelDay({ day, dayStatus, handlers }: { day: FuelDayContent; dayStatus?: ReactNode; handlers: FuelDayHandlers }) {
  const { nextDay } = day;
  const sections = day.sections.filter(({ entries }) => entries.length > 0);
  return <>
    <View className="gap-3">
      <DayStepper title={day.title} onPrevious={() => handlers.onOpenDay(day.previousDay)}
        onNext={nextDay === null ? null : () => handlers.onOpenDay(nextDay)} />
      {dayStatus}
    </View>
    <View className="rounded-lg border border-line-soft bg-surface p-6">
      <IntakeSummary intake={day.intake} onOpenKcal={handlers.onOpenKcal} />
    </View>
    {(day.pendingText !== null || day.drafts.length > 0) && <View className="gap-3">
      <Text accessibilityRole="header" className="text-xl font-semibold text-text">To review</Text>
      {day.pendingText !== null && <Text className="text-base text-muted">{day.pendingText}</Text>}
      {day.drafts.map((row) => <FoodDraftRow key={row.id} row={row} onOpen={() => handlers.onOpenDraft(row.id)} onRetry={() => handlers.onRetry(row.id)}
        onEnable={handlers.onEnable} onDiscard={() => handlers.onDiscard(row.id)} onSafetyAction={(action) => handlers.onDraftSafety(row.id, action)} />)}
    </View>}
    {sections.map((section) => <View key={section.slot} className="gap-3">
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">{section.title}</Text>
        <Text className="text-base text-muted">{section.kcalText}</Text>
      </View>
      {section.entries.map((row) => <FoodEntryRow key={row.id} row={row} onOpen={() => handlers.onOpenEntry(row.id)}
        onSafetyAction={(action) => handlers.onEntrySafety(row.id, action)} />)}
    </View>)}
    {sections.length === 0 && day.drafts.length === 0 && <Text className="text-lg text-muted">
      {day.isToday ? 'Nothing logged yet today.' : 'Nothing logged on this day.'}
    </Text>}
    <InlineNotice text={day.skippedText} />
  </>;
}

/** S7 Fuel tab (FOOD-11): pending drafts first, then entries by Meal Slot, with running totals. */
export function FuelDayTemplate({ model, dayStatus, errorText, onAddFood, ...handlers }: FuelDayHandlers & {
  model: FuelDayViewModel;
  /** Rendered in the day header, for the Logged Day marking. */
  dayStatus?: ReactNode;
  errorText: string | null;
  onAddFood: () => void;
}) {
  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="gap-6 px-6 py-8">
        <Text accessibilityRole="header" className="text-4xl font-semibold text-text">Fuel</Text>
        {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your food…</Text>}
        {model.status === 'error' && <View className="gap-3">
          <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your food. Your record hasn’t been changed.</Text>
          <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
        </View>}
        {model.status === 'ready' && <FuelDay day={model} dayStatus={dayStatus} handlers={handlers} />}
      </ScrollView>
      <View className="gap-3 border-t border-line-soft bg-bg px-6 py-4">
        <InlineNotice text={errorText} error />
        <ActionButton testID="fuel-add-food" label="Add food" onPress={onAddFood} />
      </View>
    </SafeAreaView>
  );
}
