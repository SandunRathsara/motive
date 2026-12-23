import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TodayPlanViewModel } from '@/features/plan';
import { ActionButton } from '@/components/atoms/ActionButton';

export function TodayTemplate({ model, estimateReviewed = false, onOpenSettings, onOpenPlan, onEditKcal, onEditProtein, trendLine, training, quickAdd, dataCards, recommendation, intake, nutritionStatus }: {
  model: TodayPlanViewModel;
  /** True once a review with a known estimate has run: the "starting estimate" label is gone (ONB-2). */
  estimateReviewed?: boolean;
  onOpenSettings: () => void;
  onOpenPlan: () => void;
  /** The kcal target opens its source, the Expenditure detail (TODAY-4). */
  onEditKcal: () => void;
  onEditProtein: () => void;
  trendLine?: ReactNode;
  /** Open data Escalation Cards (SAFE-6), above everything else. */
  dataCards?: ReactNode;
  /** The single pending Plan Change (TODAY-2); absent when nothing is pending. */
  recommendation?: ReactNode;
  /** Today's intake against the targets, or yesterday's summary on an empty day (TODAY-1, TODAY-6). */
  intake?: ReactNode;
  /** Under-Floor notice and rate-of-gain status (NUT-3, NUT-10). */
  nutritionStatus?: ReactNode;
  /** The card that names the next or active session and repeats its Start/Resume (TODAY-1). */
  training?: ReactNode;
  /** The always-visible quick-adds (TODAY-5), pinned under the scroll. Set is TODAY-1's one-tap Start or Resume in the bottom third. */
  quickAdd?: ReactNode;
}) {
  const startingEstimate = model.targets?.kcalOrigin === 'startingEstimate' && !estimateReviewed;
  return <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-bg">
    <ScrollView contentContainerClassName="gap-6 px-6 py-8">
      <View className="flex-row items-center gap-4">
        <View className="flex-1 gap-2">
          {/* Beside the Settings button, the largest text sizes would break both lines mid-word. */}
          <Text accessibilityRole="header" adjustsFontSizeToFit numberOfLines={1} className="text-4xl font-semibold text-text">Today</Text>
          <Text maxFontSizeMultiplier={2.5} className="text-lg text-muted">{model.dateLabel}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Settings" accessibilityHint="Opens Settings"
          onPress={onOpenSettings} className="h-14 w-14 items-center justify-center rounded-full border border-line bg-surface active:opacity-70">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="items-center gap-1">
            <View className="h-3 w-3 rounded-full bg-muted" />
            <View className="h-3 w-6 rounded-t-full bg-muted" />
          </View>
        </Pressable>
      </View>
      {dataCards}
      {recommendation}
      {intake}
      {nutritionStatus}
      {model.targets && <View className="gap-4 rounded-lg border border-line-soft bg-surface p-6">
        <View className="flex-row items-center justify-between gap-3">
          <Text accessibilityRole="header" className="flex-1 text-xl font-semibold text-text">Your targets</Text>
          {/* The chip shows on one day only (TODAY-1); history and Revert (PLAN-8) need a way in on the others. */}
          <Pressable testID="open-plan" accessibilityRole="button" accessibilityLabel="Your plan" accessibilityHint="Opens your plan and its history"
            onPress={onOpenPlan} className="min-h-12 min-w-[44px] items-end justify-center active:opacity-70">
            <Text className="text-lg text-accent">Plan</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="kcal target" accessibilityValue={{ text: `${model.targets.kcalTarget.toLocaleString()} kcal${startingEstimate ? ', starting estimate' : ''}` }}
          accessibilityHint="Opens your Expenditure Estimate and reviews" onPress={onEditKcal} className="min-h-14 gap-1 py-2 active:opacity-70">
          <Text selectable className="text-3xl font-semibold text-text">{model.targets.kcalTarget.toLocaleString()} kcal</Text>
          {startingEstimate && <Text className="text-base text-muted">starting estimate</Text>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Protein floor" accessibilityValue={{ text: `${model.targets.proteinFloorG} grams` }}
          accessibilityHint="Edit protein floor in Settings" onPress={onEditProtein} className="min-h-14 gap-1 py-2 active:opacity-70">
          <Text selectable className="text-3xl font-semibold text-text">{model.targets.proteinFloorG} g</Text>
          <Text className="text-base text-muted">protein floor</Text>
        </Pressable>
      </View>}
      {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your targets…</Text>}
      {model.status === 'error' && <View className="gap-3">
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your targets. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </View>}
      {model.chipLabel && <Pressable accessibilityRole="button" accessibilityLabel={model.chipLabel}
        accessibilityHint="Opens your plan" onPress={onOpenPlan} className="min-h-14 justify-center self-start rounded-full border border-line bg-surface px-5 py-3 active:opacity-70">
        <Text className="text-base text-text">{model.chipLabel}</Text>
      </Pressable>}
      {training}
      {trendLine}
    </ScrollView>
    {quickAdd && <View className="gap-2 border-t border-line-soft bg-bg px-6 py-3">{quickAdd}</View>}
  </SafeAreaView>;
}
