import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import type { Citation, CoachCardAction, CoachItemViewModel } from '@/features/coach';
import { CitationChips } from './CitationChips';
import { CoachEscalation } from './CoachEscalation';
import { PlanChangeExplanationCard } from './PlanChangeExplanationCard';

/** What VoiceOver hears when a reply lands; the owner's own message needs no echo. */
function announcement(item: CoachItemViewModel | undefined): string | null {
  switch (item?.kind) {
    case 'answer': return item.text;
    case 'fallback': return item.insufficientText ? `${item.reasonText} ${item.insufficientText}` : item.reasonText;
    case 'escalation': return item.card.text;
    default: return null;
  }
}

/** The thread, oldest first. Answers, fallbacks and cards arrive whole: nothing is ever streamed (COACH-2). */
export function CoachMessages({ items, sending, onOpenCitation, onCardAction }: {
  items: readonly CoachItemViewModel[];
  sending: boolean;
  onOpenCitation: (citation: Citation) => void;
  onCardAction: (action: CoachCardAction, itemId: string) => void;
}) {
  const last = items.at(-1);
  const heard = useRef(last?.id);
  useEffect(() => {
    if (last?.id === heard.current) return;
    heard.current = last?.id;
    const text = announcement(last);
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [last]);
  return (
    <View className="gap-4">
      {items.map((item) => {
        switch (item.kind) {
          case 'question': return (
            <View key={item.id} accessible className="max-w-[88%] gap-1 self-end rounded-lg bg-surface-3 px-4 py-3">
              <Text className="text-lg text-text">{item.text}</Text>
              {item.statusText && <Text className="text-base text-muted">{item.statusText}</Text>}
            </View>
          );
          case 'answer': return (
            <View key={item.id} testID="coach-answer" className="gap-3 rounded-lg bg-surface p-4">
              {item.insufficientData && <Text className="text-base text-muted">Insufficient data</Text>}
              <Text selectable className="text-lg text-text">{item.text}</Text>
              <CitationChips citations={item.citations} onOpen={onOpenCitation} />
            </View>
          );
          case 'fallback': return (
            <View key={item.id} testID="coach-fallback" className="gap-3">
              <Text className="text-base text-muted">{item.reasonText}</Text>
              {item.insufficientText && <Text className="text-lg text-text">{item.insufficientText}</Text>}
              {item.change && <PlanChangeExplanationCard change={item.change} initiallyExpanded />}
            </View>
          );
          case 'escalation': return (
            <View key={item.id} className="gap-2">
              <CoachEscalation card={item.card} onAction={(action) => onCardAction(action, item.id)} />
              {item.noteText && <Text className="text-base text-muted">{item.noteText}</Text>}
            </View>
          );
        }
      })}
      {sending && <Text accessibilityLiveRegion="polite" className="text-base text-muted">The coach is reading your data…</Text>}
    </View>
  );
}
