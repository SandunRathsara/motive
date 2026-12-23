import { ScrollView, Text, View } from 'react-native';
import type { ProxyEnrollmentViewModel } from '@/features/ai-proxy';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SettingsSection } from '@/components/organisms/SettingsSection';

export function AiProxyTemplate({ model }: { model: ProxyEnrollmentViewModel }) {
  const { key, connection } = model;
  const ready = key.state === 'ready';
  return (
    <ScrollView testID="ai-proxy" className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-8 p-6 pb-10">
      <Text className="text-lg text-muted">
        AI requests go through your own proxy, which accepts only this iPhone’s key. The private key never leaves this iPhone and isn’t in exports.
      </Text>
      <SettingsSection title="This iPhone’s key">
        {key.state === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading the key…</Text>}
        {key.state === 'failed' && <>
          <Text accessibilityLiveRegion="polite" className="text-lg text-text">{key.text}</Text>
          <ActionButton label="Try again" variant="secondary" onPress={model.retryKey} />
        </>}
        {key.state === 'ready' && <>
          <View className="gap-1 rounded-md bg-surface p-4">
            <Text className="text-base text-muted">Fingerprint (SHA-256)</Text>
            <Text selectable testID="proxy-fingerprint" className="text-lg text-text">{key.fingerprint}</Text>
            {key.software && <Text className="text-base text-muted">Software key, for this verification build only.</Text>}
          </View>
          <ActionButton label="Share public key" variant="secondary" onPress={() => { void model.share(); }} />
          <InlineNotice text={model.shareErrorText} error />
          <Text className="text-base text-muted">Pin the shared key in the Worker, and compare the fingerprint. Reinstalling Motive or deleting all data makes a new key.</Text>
        </>}
      </SettingsSection>
      <SettingsSection title="Connection">
        <Text className="text-base text-muted">The check is signed and sends none of your data.</Text>
        {connection.state === 'done' && <View testID="proxy-connection" accessible accessibilityLiveRegion="polite" className="gap-1 rounded-md bg-surface p-4">
          <Text className="text-xl font-semibold text-text">{connection.label}</Text>
          <Text className="text-base text-muted">{connection.detail}</Text>
        </View>}
        <ActionButton label={connection.state === 'checking' ? 'Checking…' : 'Check connection'}
          disabled={!ready || connection.state === 'checking'} onPress={model.check} />
      </SettingsSection>
    </ScrollView>
  );
}
