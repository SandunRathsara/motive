import { Text, View } from 'react-native';

/** What one Plan Version changed, a line per field ("kcal 2,350 → 2,200"). */
export function VersionDiff({ lines }: { lines: readonly string[] }) {
  return <View className="gap-1">
    {lines.map((line) => <Text key={line} accessibilityLabel={line.replace('→', 'to')} className="text-lg text-text">{line}</Text>)}
  </View>;
}
