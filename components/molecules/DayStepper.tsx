import { Pressable, Text, View } from 'react-native';

function DayButton({ label, symbol, testID, onPress }: { label: string; symbol: string; testID: string; onPress: (() => void) | null }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !onPress }}
      disabled={!onPress} onPress={onPress ?? undefined}
      className={`min-h-14 min-w-[48px] items-center justify-center rounded-md border border-line bg-surface active:opacity-70 ${onPress ? '' : 'opacity-40'}`}>
      <Text className="text-2xl text-text">{symbol}</Text>
    </Pressable>
  );
}

/** One day back or forward. A null handler keeps the button in place but disabled. */
export function DayStepper({ title, onPrevious, onNext }: { title: string; onPrevious: (() => void) | null; onNext: (() => void) | null }) {
  return (
    <View className="flex-row items-center gap-3">
      <DayButton label="Previous day" symbol="‹" testID="day-previous" onPress={onPrevious} />
      <Text className="flex-1 text-center text-lg text-text">{title}</Text>
      <DayButton label="Next day" symbol="›" testID="day-next" onPress={onNext} />
    </View>
  );
}
