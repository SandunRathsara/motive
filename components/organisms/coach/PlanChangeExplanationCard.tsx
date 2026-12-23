import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { ExplainedChangeViewModel } from '@/features/coach';
import { LabelledRows } from './LabelledRows';

/** The deterministic explanation (PLAN-2). Reading only: applying stays on the Plan Change itself (COACH-1). */
export function PlanChangeExplanationCard({ change, initiallyExpanded = false }: { change: ExplainedChangeViewModel; initiallyExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const { explanation } = change;
  return (
    <View className="gap-3 rounded-lg border border-line-soft bg-surface p-4">
      <Text className="text-base text-muted">{`Plan Change #${change.number} · ${change.stateText}`}</Text>
      <Text className="text-xl font-semibold text-text">{explanation.title}</Text>
      <Text className="text-lg text-text">{explanation.why}</Text>
      {expanded && <LabelledRows rows={[
        { label: 'Before', value: explanation.beforeText }, { label: 'After', value: explanation.afterText },
        ...explanation.evidence.map(({ label, value, context }) => ({ label, value, ...(context ? { note: 'Not used in the decision' } : {}) })),
        { label: 'Expected effect', value: explanation.effect }, { label: 'When', value: explanation.horizon },
        { label: 'How to reverse it', value: explanation.howToReverse },
      ]} />}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel={`${expanded ? 'Hide' : 'Show'} the evidence for Plan Change #${change.number}`}
        onPress={() => setExpanded((value) => !value)} className="min-h-12 min-w-[44px] justify-center self-start active:opacity-70">
        <Text className="text-base text-accent">{expanded ? 'Hide evidence' : 'Show evidence'}</Text>
      </Pressable>
    </View>
  );
}
