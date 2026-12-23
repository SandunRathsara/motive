import { ScrollView, Text, View } from 'react-native';
import type { CitedSourceViewModel } from '@/features/coach';
import { ActionButton } from '@/components/atoms/ActionButton';
import { LabelledRows } from '@/components/organisms/coach/LabelledRows';

/** The record behind a citation chip, as it is now. */
export function CoachSourceTemplate({ model }: { model: CitedSourceViewModel }) {
  return (
    <ScrollView className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-6 p-6 pb-10">
      {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading the source…</Text>}
      {model.status === 'missing' && <Text className="text-lg text-muted">This source is no longer available.</Text>}
      {model.status === 'error' && <>
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read this source. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </>}
      {model.status === 'ready' && <>
        <Text accessibilityRole="header" className="text-3xl font-semibold text-text">{model.title}</Text>
        <Text className="text-base text-muted">These are the values in your record now.</Text>
        <View className="rounded-lg border border-line-soft bg-surface p-4"><LabelledRows rows={model.rows} /></View>
      </>}
    </ScrollView>
  );
}
