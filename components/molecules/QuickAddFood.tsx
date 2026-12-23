import { Pressable, Text } from 'react-native';

/** The always-visible Food quick-add (TODAY-5): one tap opens the add-food sheet. Sits beside QuickAddSet. */
export function QuickAddFood({ onPress }: { onPress: () => void }) {
  return (
    <Pressable testID="quick-add-food" accessibilityRole="button" accessibilityLabel="Add food" accessibilityHint="Opens photo and describe"
      onPress={onPress} className="min-h-14 min-w-[44px] flex-row items-center justify-center gap-2 rounded-md bg-accent px-3 py-4 active:opacity-70">
      <Text accessibilityElementsHidden importantForAccessibility="no" className="text-2xl text-accent-ink">+</Text>
      <Text className="text-lg font-semibold text-accent-ink">Food</Text>
    </Pressable>
  );
}
