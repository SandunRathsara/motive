import { Pressable, Text } from 'react-native';

/** One answer in a chat, right-aligned. Tapping it opens that answer for editing. */
export function AnswerBubble({ text, caption, failed = false, accessibilityLabel, accessibilityHint, onPress }: {
  text: string;
  /** Says the state in words, e.g. "Set 2 · Saved"; the border color only repeats it. */
  caption: string;
  failed?: boolean;
  accessibilityLabel: string;
  accessibilityHint: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} onPress={onPress}
      className={`min-h-14 min-w-[56px] max-w-[85%] items-end justify-center self-end rounded-md border bg-surface-3 px-4 py-2 active:opacity-70 ${failed ? 'border-danger' : 'border-line'}`}>
      <Text className="font-display text-2xl text-text">{text}</Text>
      <Text className={`text-base ${failed ? 'text-danger' : 'text-muted'}`}>{caption}</Text>
    </Pressable>
  );
}
