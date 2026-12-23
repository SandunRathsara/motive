import { useState } from 'react';
import { View } from 'react-native';
import type { ConsentViewModel } from '@/features/consent';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SettingsRow } from '@/components/molecules/SettingsRow';
import { ConsentSheet, consentTitles } from './ConsentSheet';

const values: Record<ConsentViewModel['status'], string> = {
  loading: 'Checking…', granted: 'On', notAsked: 'Off', revoked: 'Off', termsChanged: 'Off · terms changed',
};

/** A Settings row for one consent: it opens the ask sheet when off and the revoke confirmation when on. */
export function ConsentSettings({ model }: { model: ConsentViewModel }) {
  const [sheet, setSheet] = useState<'ask' | 'revoke' | null>(null);
  return (
    <View className="gap-2">
      <SettingsRow label={consentTitles[model.kind]} value={values[model.status]} navigation disabled={model.status === 'loading'}
        accessibilityHint={model.status === 'granted' ? 'Lets you turn this off' : 'Shows what is sent before you decide'}
        onPress={() => setSheet(model.status === 'granted' ? 'revoke' : 'ask')} />
      {!sheet && <InlineNotice text={model.errorText} error />}
      {sheet && <ConsentSheet model={model} mode={sheet} onClose={() => setSheet(null)} />}
    </View>
  );
}
