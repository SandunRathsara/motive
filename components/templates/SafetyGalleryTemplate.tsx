import { ScrollView, Text, View } from 'react-native';
import type { EscalationAction, SafetyGalleryItem } from '@/features/safety';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { EscalationCard } from '@/components/organisms/safety/EscalationCard';

/** Verification build only: every Escalation Card variant. Call buttons open the real call prompt; the rest do nothing. */
export function SafetyGalleryTemplate({ items, errorText, onAction }: {
  items: readonly SafetyGalleryItem[];
  errorText: string | null;
  onAction: (action: EscalationAction) => void;
}) {
  return (
    <ScrollView className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-8 p-6 pb-10">
      <InlineNotice text={errorText} error />
      {items.map(({ key, title, card }) => <View key={key} className="gap-3">
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">{title}</Text>
        <EscalationCard model={card} announce={false} onAction={onAction} />
      </View>)}
    </ScrollView>
  );
}
