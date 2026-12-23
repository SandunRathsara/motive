import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { FoodReviewActions, FoodReviewContent } from '@/features/food/food.types';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SentenceField } from './SentenceField';

/** Parts of the meal that weren't recognized. Shown until clarified or dropped, never lost silently (FOOD-5). */
export function FoodFragments({ fragments, sentenceBlockedText, actions }: {
  fragments: FoodReviewContent['fragments'];
  sentenceBlockedText: string | null;
  actions: Pick<FoodReviewActions, 'clarifyFragment' | 'dropFragment'>;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (fragments.length === 0) return null;
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-lg font-semibold text-text">Not recognized</Text>
      {fragments.map((fragment) => {
        const open = openId === fragment.id;
        return (
          <View key={fragment.id} testID="food-fragment" className="gap-2 rounded-md border border-line bg-surface-3 px-4 py-2">
            <View className="flex-row flex-wrap items-center gap-x-4">
              <Text className="min-w-[120px] flex-1 text-base text-text">{fragment.text}</Text>
              <Pressable testID="food-fragment-clarify" accessibilityRole="button" accessibilityLabel={`Clarify ${fragment.text}`} accessibilityState={{ expanded: open }}
                onPress={() => setOpenId(open ? null : fragment.id)} className="min-h-14 min-w-[44px] items-center justify-center active:opacity-70">
                <Text className="text-base text-info">Clarify</Text>
              </Pressable>
              <Pressable testID="food-fragment-drop" accessibilityRole="button" accessibilityLabel={`Drop ${fragment.text}`}
                onPress={() => actions.dropFragment(fragment.id)} className="min-h-14 min-w-[44px] items-center justify-center active:opacity-70">
                <Text className="text-base text-danger">Drop</Text>
              </Pressable>
            </View>
            {fragment.busy && <Text accessibilityLiveRegion="polite" className="text-base text-muted">Looking this up…</Text>}
            <InlineNotice text={fragment.errorText} error />
            {open && <SentenceField testID="food-fragment-text" label={`Say what “${fragment.text}” was`} sendLabel="Send" autoFocus busy={fragment.busy}
              blockedText={sentenceBlockedText} onSubmit={(text) => actions.clarifyFragment(fragment.id, text)} />}
          </View>
        );
      })}
    </View>
  );
}
