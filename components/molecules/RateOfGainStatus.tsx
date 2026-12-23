import { Pressable, Text } from 'react-native';
import type { RateOfGainViewModel } from '@/features/nutrition';

/** Muscle Gain only (NUT-3): a neutral reading of pace, never praise. */
export function RateOfGainStatus({ model, onOpen }: { model: RateOfGainViewModel; onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[model.text, model.detail].filter(Boolean).join('. ')}
      accessibilityHint="Opens your reviews" onPress={onOpen} className="min-h-14 min-w-[44px] justify-center gap-1 active:opacity-70">
      <Text className="text-lg text-text">{model.text}</Text>
      {model.detail && <Text className="text-base text-muted">{model.detail}</Text>}
    </Pressable>
  );
}
