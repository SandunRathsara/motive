import { Text, View } from 'react-native';
import type { VerificationScenariosViewModel } from '@/features/verification';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SettingsRow } from '@/components/molecules/SettingsRow';

/** §10b fixtures, verification variant only: the route passes no model in the owner build. */
export function VerificationScenarios({ model, disabled = false }: { model: VerificationScenariosViewModel; disabled?: boolean }) {
  return (
    <View testID="verification-scenarios" className="gap-2">
      <Text accessibilityRole="header" className="pt-4 text-lg font-semibold text-text">Load a scenario</Text>
      <Text className="text-base text-muted">Works once, on a record that has just been set up.</Text>
      <InlineNotice text={model.errorText} error />
      <InlineNotice text={model.loadedId ? 'Scenario loaded.' : undefined} />
      {model.scenarios.map((scenario) => <SettingsRow key={scenario.id} label={scenario.title} detail={scenario.group}
        selected={model.loadedId === scenario.id} disabled={disabled || model.busy} onPress={() => model.load(scenario.id)} />)}
    </View>
  );
}
