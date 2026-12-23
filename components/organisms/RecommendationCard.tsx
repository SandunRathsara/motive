import { Text, View } from 'react-native';
import type { PlanChangeActions, RecommendationViewModel } from '@/features/plan';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { BeforeAfter } from '@/components/molecules/BeforeAfter';

/**
 * The one pending Plan Change (TODAY-2, PLAN-4), on Today and in the Plan screen's Proposed section. Why?
 * comes with every proposal, so the full explanation, including how to reverse it, is one tap away.
 */
export function RecommendationCard({ model, actions, onWhy }: {
  model: RecommendationViewModel;
  actions: Pick<PlanChangeActions, 'apply' | 'notNow' | 'busy' | 'failure'>;
  onWhy: (number: number) => void;
}) {
  return (
    <View testID="recommendation-card" className="gap-4 rounded-lg border border-accent bg-surface p-6">
      <View className="gap-1">
        <Text className="text-base text-muted">{model.numberText}</Text>
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">{model.title}</Text>
      </View>
      <BeforeAfter before={model.beforeText} after={model.afterText} />
      <Text className="text-lg text-text">{model.why}</Text>
      <Text className="text-base text-muted">{model.effectText}</Text>
      <InlineNotice text={actions.failure?.number === model.number ? actions.failure.text : undefined} error />
      <View className="gap-3">
        <ActionButton testID="plan-change-apply" label="Apply" accessibilityLabel={`Apply ${model.title}`} disabled={actions.busy} onPress={() => actions.apply(model.number)} />
        <View className="flex-row gap-3">
          <View className="flex-1"><ActionButton testID="plan-change-not-now" label="Not now" variant="secondary" disabled={actions.busy} onPress={() => actions.notNow(model.number)} /></View>
          <View className="flex-1"><ActionButton testID="plan-change-why" label="Why?" variant="secondary" onPress={() => onWhy(model.number)} /></View>
        </View>
      </View>
    </View>
  );
}
