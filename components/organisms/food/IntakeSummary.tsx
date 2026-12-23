import { Pressable, Text, View } from 'react-native';
import type { IntakeViewModel } from '@/features/food/food.types';
import { IntakeMeter } from '@/components/molecules/IntakeMeter';

function IntakeNumber({ label, value, detail, large, testID, hint, onPress }: {
  label: string; value: string; detail: string; large: boolean; testID: string; hint: string; onPress?: () => void;
}) {
  const content = <>
    <Text className="text-base text-muted">{label}</Text>
    <View className="flex-row flex-wrap items-baseline gap-x-3">
      <Text className={`font-display font-semibold text-text ${large ? 'text-4xl' : 'text-2xl'}`}>{value}</Text>
      {detail !== '' && <Text className="text-base text-muted">{detail}</Text>}
    </View>
  </>;
  const spoken = { accessibilityLabel: label, accessibilityValue: { text: `${value.replace('≥', 'at least').replace('—', 'unknown')} ${detail}`.trim() } };
  return onPress
    ? <Pressable testID={testID} accessibilityRole="button" accessibilityHint={hint} {...spoken} onPress={onPress} className="min-h-14 min-w-[44px] justify-center active:opacity-70">{content}</Pressable>
    : <View testID={testID} accessible accessibilityRole="text" {...spoken} className="min-h-14 justify-center">{content}</View>;
}

/** Intake against the plan: the protein floor first, then kcal as a target to land near (REQUIREMENT §11). Never red. */
export function IntakeSummary({ intake, onOpenKcal, onOpenProtein }: {
  intake: IntakeViewModel;
  onOpenKcal: () => void;
  /** Where the food numbers lead; absent on Fuel, which already shows the food. */
  onOpenProtein?: () => void;
}) {
  const macros = `Carbs ${intake.carbsText} · Fat ${intake.fatText}`;
  return (
    <View className="gap-3">
      <View className="gap-2">
        <IntakeNumber label="Protein" value={intake.proteinText} detail={intake.proteinDetail} large testID="intake-protein" hint="Opens your food" onPress={onOpenProtein} />
        <IntakeMeter progress={intake.proteinProgress} />
      </View>
      <View className="gap-2">
        <IntakeNumber label="Energy" value={intake.kcalText} detail={intake.kcalDetail} large={false} testID="intake-kcal" hint="Opens the details" onPress={onOpenKcal} />
        <IntakeMeter progress={intake.kcalProgress} />
      </View>
      {onOpenProtein
        ? <Pressable testID="intake-macros" accessibilityRole="button" accessibilityLabel={macros} accessibilityHint="Opens your food"
          onPress={onOpenProtein} className="min-h-12 min-w-[44px] justify-center active:opacity-70">
          <Text className="text-base text-muted">{macros}</Text>
        </Pressable>
        : <Text className="text-base text-muted">{macros}</Text>}
      {intake.unknownText !== null && <Text className="text-base text-muted">{intake.unknownText}</Text>}
    </View>
  );
}
