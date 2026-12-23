import { useEffect } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import type { EscalationAction, EscalationCardViewModel } from '@/features/safety';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';

const calls: readonly EscalationAction[] = ['callEmergency', 'callCrisis'];

/**
 * The fixed Escalation Card (SAFE-7). It has no animation and never closes by itself; actions stack full width so
 * they stay reachable at any text size. `announce` is off only where many cards show at once.
 */
export function EscalationCard({ model, onAction, busy = false, errorText, announce = true }: {
  model: EscalationCardViewModel;
  onAction: (action: EscalationAction) => void;
  busy?: boolean;
  errorText?: string | null;
  announce?: boolean;
}) {
  useEffect(() => { if (announce) AccessibilityInfo.announceForAccessibility(model.text); }, [announce, model.text]);
  return (
    <View testID="escalation-card" className={`gap-4 rounded-lg border bg-surface-2 p-6 ${model.tier === 'urgent' ? 'border-caution' : 'border-info'}`}>
      <Text selectable accessibilityRole="alert" className="text-lg text-text">{model.text}</Text>
      <View className="gap-3">
        {model.actions.map(({ id, label }) => <ActionButton key={id} testID={`escalation-${id}`} label={label}
          variant={calls.includes(id) ? 'primary' : 'secondary'} disabled={busy} onPress={() => onAction(id)} />)}
      </View>
      <InlineNotice text={errorText} error />
    </View>
  );
}
