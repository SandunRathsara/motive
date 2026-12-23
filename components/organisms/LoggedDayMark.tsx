import { Text, View } from 'react-native';
import type { LoggedDayViewModel } from '@/features/nutrition';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';

/** One day's Logged Day status with one-tap marking and undo (S7, NUT-5). */
export function LoggedDayMark({ model }: { model: LoggedDayViewModel }) {
  const { content } = model;
  return (
    <View testID="logged-day-mark" className="gap-3 rounded-lg border border-line-soft bg-surface p-6">
      {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading this day’s status…</Text>}
      {model.status === 'error' && <>
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read this day’s status. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" accessibilityLabel="Try reading this day’s status again" variant="secondary" onPress={model.retry} />
      </>}
      {content && <>
        <View className="gap-1">
          <Text accessibilityLiveRegion="polite" className="text-lg text-text">{content.statusText}</Text>
          <Text className="text-base text-muted">{content.detail}</Text>
        </View>
        {content.actions.map(({ mark, label }) => (
          <ActionButton key={label} label={label} variant="secondary" disabled={model.busy} onPress={() => model.setMark(mark)} />
        ))}
      </>}
      <InlineNotice text={model.errorText} error />
    </View>
  );
}
