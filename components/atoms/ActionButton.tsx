import { Pressable, Text } from 'react-native';

const variants = {
  primary: { button: 'bg-accent', text: 'font-semibold text-accent-ink' },
  secondary: { button: 'bg-surface', text: 'text-text' },
  destructive: { button: 'border border-danger bg-surface', text: 'font-semibold text-danger' },
};

export function ActionButton({ label, accessibilityLabel = label, testID, onPress, disabled = false, variant = 'primary', pinned = false }: {
  label: string;
  testID?: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: keyof typeof variants;
  /** In a dock that can't scroll: like the tab bar, its text stops growing at 1.5x and long-press shows it larger. */
  pinned?: boolean;
}) {
  const classes = variants[variant];
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      accessibilityShowsLargeContentViewer={pinned} accessibilityLargeContentTitle={label}
      className={`min-h-14 items-center justify-center rounded-md px-4 py-4 active:opacity-70 ${disabled ? 'opacity-60' : ''} ${classes.button}`}>
      <Text maxFontSizeMultiplier={pinned ? 1.5 : undefined} className={`text-lg ${classes.text}`}>{label}</Text>
    </Pressable>
  );
}
