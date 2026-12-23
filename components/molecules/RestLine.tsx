import { Pressable, Text, View } from 'react-native';
import { useRemainingSeconds } from './useRemainingSeconds';

/**
 * The current rest as a line of the chat, with +30 s and Skip in thumb reach. The pinned rest bar carries the
 * countdown. Touches here stay out of the set timer: adjusting the rest is not the start of the next set (D1).
 */
export function RestLine({ text, overText, deadlineMs, now, onAddThirty, onSkip }: {
  text: string;
  overText: string;
  deadlineMs: number;
  now: () => number;
  onAddThirty: () => void;
  onSkip: () => void;
}) {
  const over = useRemainingSeconds(deadlineMs, now) === 0;
  const button = 'min-h-14 min-w-[56px] items-center justify-center rounded-md border border-line bg-surface-2 px-4 active:opacity-70';
  return (
    <View testID="rest-line" onTouchStart={(event) => event.stopPropagation()} className="gap-2">
      <Text className="text-base text-muted">{over ? overText : text}</Text>
      {!over && (
        <View className="flex-row flex-wrap gap-2">
          <Pressable accessibilityRole="button" accessibilityLabel="Add 30 seconds to this rest" onPress={onAddThirty} className={button}>
            <Text className="text-lg text-text">+30 s</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Skip this rest" onPress={onSkip} className={button}>
            <Text className="text-lg text-text">Skip</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
