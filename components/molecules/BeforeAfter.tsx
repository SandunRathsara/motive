import { Text, View } from 'react-native';

/** The fixed before → after values of a Plan Change (PLAN-2), read as one phrase. */
export function BeforeAfter({ before, after }: { before: string; after: string }) {
  return (
    <View accessible accessibilityLabel={`From ${before} to ${after}`} className="flex-row flex-wrap items-baseline gap-x-2 gap-y-1">
      <Text className="text-lg text-muted">{before}</Text>
      <Text className="text-lg text-muted">→</Text>
      <Text className="text-lg font-semibold text-text">{after}</Text>
    </View>
  );
}
