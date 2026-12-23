import { Text, View } from 'react-native';

/** Marks a session that a Deload made lighter on purpose (TRN-10). Words, never color alone. */
export function DeloadBadge() {
  return <View className="self-start rounded-sm border border-line px-2 py-1">
    <Text className="text-base text-muted">Deload session</Text>
  </View>;
}
