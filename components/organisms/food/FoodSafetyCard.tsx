import { useEffect } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import type { EscalationAction, EscalationCardViewModel } from '@/features/safety';
import { ActionButton } from '@/components/atoms/ActionButton';

/** The Escalation Card beside a saved meal (FOOD-12). Announced once; it stays until the owner picks an action. */
export function FoodSafetyCard({ card, onAction }: { card: EscalationCardViewModel; onAction: (action: EscalationAction) => void }) {
  useEffect(() => { AccessibilityInfo.announceForAccessibility(card.text); }, [card.text]);
  return (
    <View testID="food-safety-card" className="gap-4 rounded-md border border-caution bg-surface-2 p-4">
      <Text selectable accessibilityRole="alert" className="text-lg text-text">{card.text}</Text>
      <View className="gap-2">
        {card.actions.map(({ id, label }) => <ActionButton key={id} testID={`food-safety-${id}`} label={label}
          variant={id === 'callEmergency' || id === 'callCrisis' ? 'primary' : 'secondary'} onPress={() => onAction(id)} />)}
      </View>
    </View>
  );
}
