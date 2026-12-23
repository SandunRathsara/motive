import { Pressable, Text } from 'react-native';

/** COACH-4: on every AI surface, and the way to What the coach can see. */
export function AiLabel({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="AI, uses your data" accessibilityHint="Opens What the coach can see"
      onPress={onPress} className="min-h-12 min-w-[44px] justify-center self-start">
      <Text className="text-base text-muted">AI · uses your data ›</Text>
    </Pressable>
  );
}
