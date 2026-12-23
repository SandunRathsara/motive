import { Pressable, Text } from 'react-native';

/** COACH-4: on every AI surface, and the way to what that AI is sent: What the coach can see, or for food its recognition terms. */
export function AiLabel({ hint = 'Opens What the coach can see', onPress }: { hint?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="AI, uses your data" accessibilityHint={hint}
      onPress={onPress} className="min-h-12 min-w-[44px] justify-center self-start active:opacity-70">
      <Text className="text-base text-muted">AI · uses your data ›</Text>
    </Pressable>
  );
}
