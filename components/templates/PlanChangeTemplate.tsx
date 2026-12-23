import type { ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { PlanChangeActions, PlanChangeDetailContent, PlanChangeDetailViewModel } from '@/features/plan';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { BeforeAfter } from '@/components/molecules/BeforeAfter';

const heading = 'text-lg font-semibold text-text';

function Rows({ rows }: { rows: PlanChangeDetailContent['evidence'] }) {
  return <>{rows.map((row, index) => <View key={`${index}-${row.label}`} accessible accessibilityLabel={`${row.label}, ${row.value}`} className="gap-1">
    <Text className="text-base text-muted">{row.label}</Text>
    <Text className="text-lg text-text">{row.value}</Text>
  </View>)}</>;
}

/**
 * Why? (PLAN-4): the deterministic explanation and the frozen Evidence Snapshot of one Plan Change, offline
 * and without consent. Also opened from history, where the actions follow the change's state.
 */
export function PlanChangeTemplate({ model, actions, askCoach }: {
  model: PlanChangeDetailViewModel;
  actions: PlanChangeActions;
  /** "Ask the coach" (slice 11): always below the deterministic explanation, never in place of it. */
  askCoach?: ReactNode;
}) {
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="gap-6 p-6">
        {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading the explanation…</Text>}
        {model.status === 'missing' && <Text className="text-lg text-muted">This Plan Change couldn’t be found.</Text>}
        {model.status === 'error' && <View className="gap-3">
          <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read this explanation. Your record hasn’t been changed.</Text>
          <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
        </View>}
        {model.status === 'ready' && <>
          <View className="gap-1">
            <Text className="text-base text-muted">{model.numberText}</Text>
            <Text accessibilityRole="header" className="text-3xl font-semibold text-text">{model.title}</Text>
            <Text accessibilityLiveRegion="polite" className="text-base text-muted">{model.stateText}</Text>
          </View>
          <BeforeAfter before={model.beforeText} after={model.afterText} />
          <View className="gap-3">
            <Text accessibilityRole="header" className={heading}>Why</Text>
            <Text className="text-lg text-text">{model.why}</Text>
            <View className="gap-3 rounded-lg border border-line-soft bg-surface p-6"><Rows rows={model.evidence} /></View>
          </View>
          <View className="gap-2">
            <Text accessibilityRole="header" className={heading}>What to expect</Text>
            <Text className="text-lg text-text">{model.effect}</Text>
            <Text className="text-lg text-text">{model.horizon}</Text>
          </View>
          <View className="gap-2">
            <Text accessibilityRole="header" className={heading}>How to reverse it</Text>
            <Text className="text-lg text-text">{model.howToReverse}</Text>
          </View>
          {model.context.length > 0 && <View className="gap-3">
            <Text accessibilityRole="header" className={heading}>Not used in the decision</Text>
            <View className="gap-3 rounded-lg border border-line-soft bg-surface p-6"><Rows rows={model.context} /></View>
          </View>}
          {askCoach}
        </>}
      </ScrollView>
      {model.status === 'ready' && (model.pending || model.revertible || actions.failure) && <View className="gap-3 border-t border-line-soft px-6 pb-2 pt-3">
        <InlineNotice text={actions.failure?.text} error />
        {model.pending && <>
          <ActionButton testID="plan-change-apply" label="Apply" disabled={actions.busy} onPress={() => actions.apply(model.number)} />
          <ActionButton testID="plan-change-not-now" label="Not now" variant="secondary" disabled={actions.busy} onPress={() => actions.notNow(model.number)} />
        </>}
        {model.revertible && <ActionButton testID="plan-change-revert" label="Revert" variant="secondary" disabled={actions.busy} onPress={() => actions.revert(model.number)} />}
      </View>}
    </SafeAreaView>
  );
}
