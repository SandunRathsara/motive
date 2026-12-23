import { Children, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

/** Keeps a decision point to a handful of choices (UX-11): the rest is one tap away. */
export function ShowMoreList({ limit, noun, step, children }: {
  limit: number;
  noun: string;
  /** For a long newest-first list: how many older items each tap adds, instead of all of them at once. */
  step?: number;
  children: ReactNode;
}) {
  const [added, setAdded] = useState(0);
  const items = Children.toArray(children);
  const hasMore = items.length > limit + added;
  const label = !hasMore ? `Show fewer ${noun}` : step ? `Show older ${noun}` : `Show all ${items.length} ${noun}`;
  return (
    <View className="gap-3">
      {items.slice(0, limit + added)}
      {items.length > limit && <Pressable accessibilityRole="button" accessibilityState={{ expanded: added > 0 }} accessibilityLabel={label}
        onPress={() => setAdded(hasMore ? added + (step ?? Infinity) : 0)} className="min-h-12 min-w-[44px] items-center justify-center self-start px-2 active:opacity-70">
        <Text className="text-base text-accent">{label}</Text>
      </Pressable>}
    </View>
  );
}
