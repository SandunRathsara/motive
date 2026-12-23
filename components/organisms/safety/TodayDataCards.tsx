import { useEffect } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import type { DataCardsViewModel } from '@/features/safety';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { EscalationCard } from './EscalationCard';

/** Open data Escalation Cards on Today (TODAY-1, SAFE-6). Dismiss is their only action. */
export function TodayDataCards({ model }: { model: DataCardsViewModel }) {
  // One announcement for all cards: a second one would cut off the first.
  const text = model.cards.map(({ card }) => card.text).join(' ');
  useEffect(() => { if (text) AccessibilityInfo.announceForAccessibility(text); }, [text]);
  if (!model.cards.length && !model.errorText) return null;
  return (
    <View className="gap-4">
      {model.cards.map(({ episodeId, card }) => <EscalationCard key={episodeId} model={card} busy={model.busy} announce={false}
        onAction={(action) => { if (action === 'dismiss') model.dismiss(episodeId); }} />)}
      <InlineNotice text={model.errorText} error />
    </View>
  );
}
