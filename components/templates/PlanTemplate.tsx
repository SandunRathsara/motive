import { ScrollView, Text, View } from 'react-native';
import type { PlanChangeActions, PlanScreenViewModel } from '@/features/plan';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SettingsRow } from '@/components/molecules/SettingsRow';
import { PlanHistory } from '@/components/organisms/PlanHistory';
import { RecommendationCard } from '@/components/organisms/RecommendationCard';

/** S13: Proposed at the top, the current Plan Version, then the full history (PLAN-10, PLAN-11). */
export function PlanTemplate({ model, actions, onOpenChange, onOpenExpenditure }: {
  model: PlanScreenViewModel;
  actions: PlanChangeActions;
  onOpenChange: (number: number) => void;
  /** Opens the estimate and reviews behind the kcal target (S17). */
  onOpenExpenditure?: () => void;
}) {
  const { failure } = actions;
  // A failed action reports beside its own card or history row; this covers a change that is in neither.
  const unplaced = model.status === 'ready' && failure && failure.number !== model.proposed?.number
    && !model.versions.some((version) => version.changeNumber === failure.number) ? failure.text : undefined;
  return (
    <ScrollView className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-8 p-6 pb-10">
      {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your plan…</Text>}
      {model.status === 'error' && <View className="gap-3">
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your plan. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </View>}
      {model.status === 'ready' && <>
        <InlineNotice text={unplaced} error />
        {model.proposed && <View className="gap-3">
          <Text accessibilityRole="header" className="text-xl font-semibold text-text">Proposed</Text>
          <RecommendationCard model={model.proposed} actions={actions} onWhy={onOpenChange} />
        </View>}
        <View className="gap-3">
          <Text accessibilityRole="header" className="text-xl font-semibold text-text">Current plan</Text>
          <View testID="current-plan" className="gap-3 rounded-lg border border-line-soft bg-surface p-6">
            <View>
              <Text className="text-2xl font-semibold text-text">{model.current.label}</Text>
              <Text className="text-base text-muted">{model.current.sinceText}</Text>
            </View>
            {model.current.rows.map((row) => <View key={row.label} accessible accessibilityLabel={`${row.label}, ${row.value}`} className="gap-1">
              <Text className="text-base text-muted">{row.label}</Text>
              <Text className="text-lg text-text">{row.value}</Text>
            </View>)}
          </View>
          {onOpenExpenditure && <SettingsRow label="Expenditure and reviews" navigation onPress={onOpenExpenditure} />}
        </View>
        <PlanHistory versions={model.versions} notApplied={model.notApplied} busy={actions.busy} failure={failure} onOpenChange={onOpenChange} onRevert={actions.revert} />
        {model.skippedText && <Text className="text-base text-muted">{model.skippedText}</Text>}
      </>}
    </ScrollView>
  );
}
