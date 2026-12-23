import { Pressable, Text, View } from 'react-native';

/** A compact single choice without a visible heading; the group label is for VoiceOver. Wraps at large text sizes. */
export function ChoiceChips<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: T; label: string; accessibilityLabel?: string; testID?: string }[];
  /** Null when none of the options applies. */
  value: T | null;
  onChange: (value: T) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row flex-wrap gap-2">
      {options.map((option) => {
        const checked = value === option.value;
        return (
          <Pressable key={option.value} testID={option.testID} accessibilityRole="radio" accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ checked }} onPress={() => onChange(option.value)}
            className={`min-h-[44px] min-w-[48px] grow items-center justify-center rounded-sm border bg-surface-2 px-2 py-2 active:opacity-70 ${checked ? 'border-accent' : 'border-line'}`}>
            <Text className={`text-base text-text ${checked ? 'font-semibold' : ''}`}>{checked ? '✓ ' : ''}{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
