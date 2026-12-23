import { useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { InlineNotice } from '@/components/atoms/InlineNotice';

/** Mirrors the food schema's text limit; components can't import feature values (ARCHITECTURE §4). */
export const foodTextLimit = 2000;

/** One labelled line and a send button: clarify, add, describe, edit. The text stays until `onSubmit` resolves true. */
export function SentenceField({ label, sendLabel, testID, initialText = '', autoFocus = false, busy = false, prominent = false, blockedText = null, errorText = null, onSubmit }: {
  label: string;
  sendLabel: string;
  /** The input's id; the button gets `<testID>-send`. */
  testID: string;
  initialText?: string;
  autoFocus?: boolean;
  busy?: boolean;
  /** Accent button, when this is the screen's primary action. */
  prominent?: boolean;
  /** Why sending is unavailable now. Typing still works, so losing the network never loses the text. */
  blockedText?: string | null;
  errorText?: string | null;
  onSubmit: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState(initialText);
  const [sending, setSending] = useState(false);
  const working = busy || sending;
  const canSend = !working && blockedText === null && text.trim() !== '';
  const send = async () => {
    if (!canSend) return;
    Keyboard.dismiss();
    setSending(true);
    try {
      if (await onSubmit(text.trim())) setText('');
    } finally {
      setSending(false);
    }
  };
  const ink = !canSend ? 'text-muted' : prominent ? 'text-accent-ink' : 'text-text';
  return (
    <View className="gap-2">
      <Text className="text-base text-muted">{label}</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        <TextInput testID={testID} accessibilityLabel={label} accessibilityState={{ disabled: working, busy: working }} editable={!working}
          autoFocus={autoFocus} value={text} onChangeText={setText} maxLength={foodTextLimit}
          returnKeyType="send" onSubmitEditing={() => { void send(); }}
          className="min-h-14 min-w-[180px] flex-1 rounded-sm border border-line bg-surface-2 px-4 py-3 text-lg text-text" />
        <Pressable testID={`${testID}-send`} accessibilityRole="button" accessibilityLabel={sendLabel} accessibilityHint={label}
          accessibilityState={{ disabled: !canSend, busy: working }} disabled={!canSend} onPress={() => { void send(); }}
          className={`min-h-14 min-w-[44px] items-center justify-center rounded-md border px-4 active:opacity-70 ${canSend && prominent ? 'border-accent bg-accent' : 'border-line bg-surface-2'}`}>
          <Text className={`text-base font-semibold ${ink}`}>{working ? 'Working…' : sendLabel}</Text>
        </Pressable>
      </View>
      {blockedText !== null && <Text className="text-base text-muted">{blockedText}</Text>}
      <InlineNotice text={errorText} error />
    </View>
  );
}
