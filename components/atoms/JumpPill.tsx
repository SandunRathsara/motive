import { Pressable, Text, View } from 'react-native';

/** Floats over the end of a scrolled-up list and returns to its newest item. */
export function JumpPill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 bottom-2 items-center">
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
        className="min-h-14 min-w-[56px] flex-row items-center justify-center gap-2 rounded-full border border-line bg-surface-3 px-5 py-2 active:opacity-70">
        <Text className="text-base font-semibold text-text">{label}</Text>
        <Text accessibilityElementsHidden importantForAccessibility="no" className="text-base text-text">↓</Text>
      </Pressable>
    </View>
  );
}
