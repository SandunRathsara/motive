import { useState } from 'react';
import { Text, View } from 'react-native';
import type { AskCoachViewModel } from '@/features/coach';
import type { ConsentViewModel } from '@/features/consent';
import { ActionButton } from '@/components/atoms/ActionButton';
import { ConsentSheet } from '@/components/organisms/ConsentSheet';

/** "Ask the coach" below a Plan Change's explanation (PLAN-4). Disabled with a reason offline; without consent it asks first. */
export function AskCoachAction({ model, consent, onAsk }: { model: AskCoachViewModel; consent: ConsentViewModel; onAsk: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <View className="gap-2">
      <ActionButton testID="ask-coach" label="Ask the coach" variant="secondary" disabled={model.status === 'disabled'}
        onPress={() => { if (model.status === 'consent') setAsking(true); else onAsk(); }} />
      {model.reasonText && <Text className="text-base text-muted">{model.reasonText}</Text>}
      {asking && <ConsentSheet model={consent} mode="ask" onClose={() => setAsking(false)} onGranted={onAsk} />}
    </View>
  );
}
