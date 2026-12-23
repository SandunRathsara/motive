import { Pressable, Text } from 'react-native';

/** One tappable answer. The primary tile is the large accent one; the rest pair up two to a row. */
export function ChoiceTile({ testID, label, detail, accessibilityLabel = label, primary = false, disabled = false, onPress }: {
  testID?: string;
  label: string;
  detail?: string | null;
  accessibilityLabel?: string;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={detail ?? undefined}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      className={`items-center justify-center rounded-md border px-3 py-2 active:opacity-70 ${disabled ? 'opacity-60' : ''} ${
        primary ? 'min-h-20 border-accent bg-accent' : 'min-h-14 min-w-[45%] max-w-full shrink grow border-line bg-surface-2'}`}>
      <Text className={`text-center ${primary ? 'font-display text-3xl font-semibold text-accent-ink' : 'text-lg text-text'}`}>{label}</Text>
      {detail && <Text className={`text-center text-base ${primary ? 'text-accent-ink' : 'text-muted'}`}>{detail}</Text>}
    </Pressable>
  );
}
