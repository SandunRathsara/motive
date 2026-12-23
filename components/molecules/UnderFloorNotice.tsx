import { Text, View } from 'react-native';

/** The fixed Under-Floor text (NUT-10). Calm by rule: never red, never an alert. */
export function UnderFloorNotice({ text }: { text: string }) {
  return (
    <View className="rounded-lg border border-line bg-surface p-5">
      <Text selectable accessibilityLiveRegion="polite" className="text-base text-text">{text}</Text>
    </View>
  );
}
