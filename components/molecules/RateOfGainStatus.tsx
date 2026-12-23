import { Text, View } from 'react-native';
import type { RateOfGainViewModel } from '@/features/nutrition';

/** Muscle Gain only (NUT-3): a neutral reading of pace, never praise. */
export function RateOfGainStatus({ model }: { model: RateOfGainViewModel }) {
  return (
    <View accessible accessibilityLabel={[model.text, model.detail].filter(Boolean).join('. ')} className="gap-1">
      <Text className="text-lg text-text">{model.text}</Text>
      {model.detail && <Text className="text-base text-muted">{model.detail}</Text>}
    </View>
  );
}
