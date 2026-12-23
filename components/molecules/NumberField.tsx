import { Text, TextInput, View } from 'react-native';
import { InlineNotice } from '@/components/atoms/InlineNotice';

/** A labelled number input with its inline error. The value stays text until the owning feature validates it. */
export function NumberField({ label, value, error, integer = false, disabled = false, onChange, onBlur }: {
  label: string; value: string; error?: string; integer?: boolean; disabled?: boolean; onChange: (value: string) => void; onBlur: () => void;
}) {
  return <View className="gap-1">
    <Text className="text-base text-text">{label}</Text>
    <TextInput accessibilityLabel={label} accessibilityRole="text" accessibilityValue={{ text: value }} accessibilityState={{ disabled }}
      accessibilityHint={error} editable={!disabled} value={value} onChangeText={onChange} onBlur={onBlur}
      inputMode={integer ? 'numeric' : 'decimal'} returnKeyType="done" autoCorrect={false}
      className="min-h-12 rounded-sm border border-line bg-surface px-3 py-2 text-lg text-text" />
    <InlineNotice text={error} error />
  </View>;
}
