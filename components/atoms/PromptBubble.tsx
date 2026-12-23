import { Text, View } from 'react-native';

/** One line of the app's side of a chat, left-aligned. */
export function PromptBubble({ testID, text }: { testID?: string; text: string }) {
  return (
    <View className="max-w-[85%] self-start rounded-md border border-line-soft bg-surface px-4 py-3">
      <Text testID={testID} className="text-lg text-text">{text}</Text>
    </View>
  );
}
