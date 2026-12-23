import { Text, View } from 'react-native';
import type { CoachAccess, CoachOverviewViewModel } from '@/features/coach';
import { ActionButton } from '@/components/atoms/ActionButton';
import { PlanChangeExplanationCard } from './PlanChangeExplanationCard';

/** What Coach offers without the model: Motive's own explanations of the pending and recent Plan Changes (COACH-3). */
export function CoachOverview({ model, access, onTurnOn }: { model: CoachOverviewViewModel; access: CoachAccess; onTurnOn: () => void }) {
  return (
    <View className="gap-4">
      {access.reasonText && <Text className="text-lg text-text">{access.reasonText}</Text>}
      {access.state === 'consentNeeded' && <ActionButton testID="coach-turn-on" label="Turn on AI Coach" variant="secondary" onPress={onTurnOn} />}
      <Text accessibilityRole="header" className="text-xl font-semibold text-text">Your Plan Changes, explained</Text>
      {model.status === 'loading' && <Text className="text-lg text-muted">Loading your Plan Changes…</Text>}
      {model.status === 'error' && <>
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your Plan Changes. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </>}
      {model.status === 'ready' && (model.changes.length === 0
        ? <Text className="text-lg text-muted">No Plan Changes to explain yet. They appear after your weekly reviews.</Text>
        : model.changes.map((change) => <PlanChangeExplanationCard key={change.number} change={change} />))}
    </View>
  );
}
