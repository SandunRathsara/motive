import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { SentContextViewModel } from '@/features/coach';
import { ActionButton } from '@/components/atoms/ActionButton';
import { LabelledRows } from '@/components/organisms/coach/LabelledRows';

/** What the coach can see (COACH-4): the last request, readable first and then byte for byte. */
export function CoachContextTemplate({ model }: { model: SentContextViewModel | null }) {
  const [exact, setExact] = useState(false);
  return (
    <ScrollView className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-6 p-6 pb-10">
      <Text className="text-lg text-text">
        The coach gets only what is listed here, and only when you ask. It never gets photos, names, app or device names, or raw Apple Health samples.
      </Text>
      {!model ? <Text className="text-lg text-muted">Nothing has been sent since Motive was opened. This list isn’t saved, so it is empty after a restart.</Text> : <>
        <Text className="text-base text-muted">{model.sentText}</Text>
        {model.sections.map((section) => (
          <View key={section.title} className="gap-3">
            <Text accessibilityRole="header" className="text-xl font-semibold text-text">{section.title}</Text>
            <View className="rounded-lg border border-line-soft bg-surface p-4"><LabelledRows rows={section.rows} limit={8} /></View>
          </View>
        ))}
        <ActionButton label={exact ? 'Hide the exact text' : 'Show the exact text sent'} variant="secondary" onPress={() => setExact((value) => !value)} />
        {exact && <Text selectable testID="coach-exact-text" className="text-base text-muted">{model.exactText}</Text>}
      </>}
    </ScrollView>
  );
}
