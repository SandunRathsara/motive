import { Modal, ScrollView, Text, View } from 'react-native';
import type { ConsentKind, ConsentViewModel } from '@/features/consent';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';

export const consentTitles: Record<ConsentKind, string> = { foodRecognition: 'Food recognition', aiCoach: 'AI Coach' };

/**
 * One sheet for both AI-1 consents. `ask` names the provider, what is sent, its retention and what works
 * without it; `revoke` shows the retention copy. It closes itself only after the choice is saved.
 * `about` is behind the food AI label (COACH-4): it states what is sent and asks for nothing.
 */
export function ConsentSheet({ model, mode, onClose, onGranted }: {
  model: ConsentViewModel;
  mode: 'ask' | 'revoke' | 'about';
  onClose: () => void;
  onGranted?: () => void;
}) {
  const { terms, busy } = model;
  const title = consentTitles[model.kind];
  const asking = mode === 'ask';
  const confirm = async () => {
    if (!await (asking ? model.grant() : model.revoke())) return;
    onClose();
    if (asking) onGranted?.();
  };
  const about = mode === 'about';
  const sent = [
    { heading: 'Provider', text: terms.provider ?? 'No AI provider is set up in this build, so this can’t be turned on.' },
    { heading: 'What is sent', text: terms.dataSent },
    { heading: 'What they keep', text: terms.retention },
  ];
  const sections = about ? sent : asking ? [...sent, { heading: 'Without it', text: terms.withoutIt }] : [
    { heading: 'What stops', text: 'Nothing more is sent. Nothing is deleted from this iPhone.' },
    { heading: 'What they keep', text: terms.retention },
    { heading: 'Without it', text: terms.withoutIt },
  ];
  return (
    <Modal testID="consent-sheet" visible presentationStyle="pageSheet" animationType="slide" allowSwipeDismissal onRequestClose={onClose}>
      <ScrollView testID="consent-sheet-content" accessibilityViewIsModal className="flex-1 bg-bg"
        contentContainerClassName="gap-4 p-6 pb-10" contentInsetAdjustmentBehavior="automatic">
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">
          {about ? `${title} uses your data` : asking ? `Turn on ${title}?` : `Turn off ${title}?`}
        </Text>
        {asking && model.status === 'termsChanged' && <Text className="text-lg text-text">
          The terms changed since you agreed, so nothing is sent until you agree again.
        </Text>}
        {sections.map(({ heading, text }) => <View key={heading} className="gap-1">
          <Text accessibilityRole="header" className="text-base font-semibold text-muted">{heading}</Text>
          <Text className="text-lg text-text">{text}</Text>
        </View>)}
        {asking && <Text className="text-base text-muted">You can turn this off in Settings at any time.</Text>}
        <InlineNotice text={model.errorText} error />
        {!about && <ActionButton label={asking ? 'Agree and turn on' : 'Turn off'} disabled={busy || (asking && terms.provider === null)}
          onPress={() => { void confirm(); }} />}
        <ActionButton label={about ? 'Close' : asking ? 'Not now' : 'Keep on'} variant="secondary" disabled={busy} onPress={onClose} />
      </ScrollView>
    </Modal>
  );
}
