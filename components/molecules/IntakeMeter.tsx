import { View } from 'react-native';

const widths = ['w-0', 'w-[10%]', 'w-[20%]', 'w-[30%]', 'w-[40%]', 'w-[50%]', 'w-[60%]', 'w-[70%]', 'w-[80%]', 'w-[90%]', 'w-full'] as const;

/** Rounds down, so the line is full only once the target is reached; anything above zero shows a sliver. */
const step = (progress: number) => !(progress > 0) ? 0 : Math.min(10, Math.max(1, Math.floor(progress * 10 + 1e-9)));

/** Decorative: the numbers beside it say the same in words, so VoiceOver skips it. Never turns red over target. */
export function IntakeMeter({ progress }: { progress: number }) {
  return (
    <View testID="intake-meter" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      className="h-2 overflow-hidden rounded-full bg-surface-3">
      <View className={`h-2 rounded-full bg-accent ${widths[step(progress)]}`} />
    </View>
  );
}
