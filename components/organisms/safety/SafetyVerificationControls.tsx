import { View } from 'react-native';
import type { WeightSeedViewModel } from '@/features/safety';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SettingsRow } from '@/components/molecules/SettingsRow';

export interface SafetyVerificationControlsProps { seed: WeightSeedViewModel; onOpenFixtures: () => void; onOpenGallery: () => void }

/** Verification build only (§10b Safety evidence). */
export function SafetyVerificationControls({ seed, onOpenFixtures, onOpenGallery }: SafetyVerificationControlsProps) {
  return (
    <View className="gap-2">
      <SettingsRow label="Safety fixtures" navigation onPress={onOpenFixtures} />
      <SettingsRow label="Escalation Card gallery" navigation onPress={onOpenGallery} />
      <SettingsRow label="Seed a 4% weight change" detail="Adds 21 days of test weigh-ins" disabled={seed.busy} onPress={seed.seed} />
      <SettingsRow label="Clear seeded weigh-ins" disabled={seed.busy} onPress={seed.clear} />
      <InlineNotice text={seed.errorText ?? seed.statusText} error={seed.errorText !== null} />
    </View>
  );
}
