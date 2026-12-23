import { ScrollView, Text } from 'react-native';
import type { CoachThreadListViewModel } from '@/features/coach';
import { ActionButton } from '@/components/atoms/ActionButton';
import { SettingsRow } from '@/components/molecules/SettingsRow';
import { ShowMoreList } from '@/components/molecules/ShowMoreList';

/** Earlier conversations, newest first; each opens read-only (COACH-5). */
export function CoachThreadsTemplate({ model, onOpen }: { model: CoachThreadListViewModel; onOpen: (threadId: string) => void }) {
  return (
    <ScrollView className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-4 p-6 pb-10">
      {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your conversations…</Text>}
      {model.status === 'error' && <>
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your conversations. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </>}
      {model.status === 'ready' && <>
        {model.skippedText && <Text className="text-base text-muted">{model.skippedText}</Text>}
        {model.threads.length === 0 ? <Text className="text-lg text-muted">No conversations yet. They stay on this iPhone.</Text>
          : <ShowMoreList limit={8} noun="conversations">
            {model.threads.map((thread) => <SettingsRow key={thread.id} label={thread.title} detail={thread.detail} navigation onPress={() => onOpen(thread.id)} />)}
          </ShowMoreList>}
      </>}
    </ScrollView>
  );
}
