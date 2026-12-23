import { useState } from 'react';
import { TextInput, View } from 'react-native';
import type { CoachSendOutcome } from '@/features/coach';
import { ActionButton } from '@/components/atoms/ActionButton';

/**
 * Bottom-anchored question box (UX-8). Send always stays reachable, because the on-device Warning Sign check runs offline
 * and without consent; the screen says why nothing will leave the device. The draft clears only once it is in the record.
 */
export function CoachComposer({ onSend, maxLength = 4_000 }: { onSend: (text: string) => Promise<CoachSendOutcome>; maxLength?: number }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const text = draft;
    setBusy(true);
    try {
      // Typing during the check is kept: only the text that was sent is cleared.
      if (await onSend(text) === 'committed') setDraft((current) => (current === text ? '' : current));
    } finally { setBusy(false); }
  };
  return (
    <View className="gap-2">
      <TextInput testID="coach-composer" accessibilityLabel="Ask the coach" placeholder="Ask about your training, food or trends"
        value={draft} onChangeText={setDraft} multiline maxLength={maxLength}
        className="max-h-40 min-h-14 rounded-md border border-line bg-surface px-4 py-3 text-lg text-text placeholder:text-muted" />
      <ActionButton testID="coach-send" label="Send" disabled={busy || draft.trim().length === 0} onPress={() => { void submit(); }} />
    </View>
  );
}
