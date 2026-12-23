import { Text, View } from 'react-native';
import type { ReviewResultViewModel } from '@/features/nutrition';
import { UnderFloorNotice } from '@/components/molecules/UnderFloorNotice';

/** One nutrition review: "no change" is a result with a reason, never silence (NUT-7). */
export function ReviewResult({ model }: { model: ReviewResultViewModel }) {
  return (
    <View className="gap-2 rounded-lg border border-line-soft bg-surface p-5">
      <Text className="text-base text-muted">{model.dateText}</Text>
      <Text selectable className="text-xl font-semibold text-text">{model.headline}</Text>
      {model.details.map((detail) => <Text key={detail} selectable className="text-base text-text">{detail}</Text>)}
      {model.estimateText && <Text selectable className="text-base text-muted">{model.estimateText}</Text>}
      {model.underFloorText && <UnderFloorNotice text={model.underFloorText} />}
    </View>
  );
}
