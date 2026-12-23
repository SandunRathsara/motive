import { Text, View } from 'react-native';
import type { NutritionStatusViewModel } from '@/features/nutrition';
import { ActionButton } from '@/components/atoms/ActionButton';
import { RateOfGainStatus } from '@/components/molecules/RateOfGainStatus';
import { UnderFloorNotice } from '@/components/molecules/UnderFloorNotice';

/** Fills Today's nutrition slot; renders nothing when there is nothing to say (NUT-3, NUT-10). */
export function TodayNutritionStatus({ model, onOpenReviews }: { model: NutritionStatusViewModel; onOpenReviews: () => void }) {
  if (model.failed) return (
    <View className="gap-3">
      <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your nutrition status. Your record hasn’t been changed.</Text>
      <ActionButton label="Try again" accessibilityLabel="Try reading your nutrition status again" variant="secondary" onPress={model.retry} />
    </View>
  );
  if (!model.underFloorText && !model.rateOfGain) return null;
  return (
    <View className="gap-4">
      {model.underFloorText && <UnderFloorNotice text={model.underFloorText} />}
      {model.rateOfGain && <RateOfGainStatus model={model.rateOfGain} onOpen={onOpenReviews} />}
    </View>
  );
}
