import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ExpenditureDetailViewModel } from '@/features/nutrition';
import { ActionButton } from '@/components/atoms/ActionButton';
import { ShowMoreList } from '@/components/molecules/ShowMoreList';
import { UnderFloorNotice } from '@/components/molecules/UnderFloorNotice';
import { ReviewResult } from '@/components/organisms/ReviewResult';

export function ExpenditureTemplate({ model, onEditKcal }: { model: ExpenditureDetailViewModel; onEditKcal: () => void }) {
  const { content } = model;
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="gap-8 p-6">
        {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your Expenditure Estimate…</Text>}
        {model.status === 'error' && <View className="gap-3">
          <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your Expenditure Estimate. Your record hasn’t been changed.</Text>
          <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
        </View>}
        {content && <>
          <View className="gap-3">
            <Text accessibilityRole="header" className="text-xl font-semibold text-text">Expenditure Estimate</Text>
            <Text selectable className="text-3xl font-semibold text-text">{content.estimate.known ? content.estimate.valueText : 'Insufficient'}</Text>
            {!content.estimate.known && <Text selectable className="text-lg text-text">{content.estimate.shortfallText}</Text>}
            <Text className="text-base text-muted">{content.windowText}</Text>
            {content.figures.map(({ label, value }) => (
              <View key={label} accessible accessibilityLabel={`${label}: ${value}`} className="gap-1">
                <Text className="text-base text-muted">{label}</Text>
                <Text className="text-lg text-text">{value}</Text>
              </View>
            ))}
            {content.excluded.length > 0 && <View className="gap-1">
              <Text className="text-base text-muted">Left out</Text>
              {content.excluded.map((line) => <Text key={line} className="text-base text-text">{line}</Text>)}
            </View>}
          </View>
          {content.underFloorText && <UnderFloorNotice text={content.underFloorText} />}
          <View className="gap-3">
            <Text accessibilityRole="header" className="text-xl font-semibold text-text">Your kcal target</Text>
            <Text selectable className="text-lg text-text">{content.targetText}</Text>
            <Text className="text-base text-muted">{content.usedText}</Text>
            <ActionButton label="Edit kcal target" variant="secondary" onPress={onEditKcal} />
          </View>
          <View className="gap-3">
            <Text accessibilityRole="header" className="text-xl font-semibold text-text">Weekly reviews</Text>
            <Text className="text-base text-muted">{content.nextReviewText}</Text>
            {content.reviews.length === 0 && <Text className="text-base text-muted">No reviews yet.</Text>}
            <ShowMoreList limit={4} noun="reviews">
              {content.reviews.map((review) => <ReviewResult key={review.id} model={review} />)}
            </ShowMoreList>
            {content.skippedText && <Text className="text-base text-muted">{content.skippedText}</Text>}
          </View>
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}
