import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { CoachOverviewViewModel } from '@/features/coach';
import { AiLabel } from '@/components/organisms/coach/AiLabel';
import { CoachConversation, type CoachConversationProps } from '@/components/organisms/coach/CoachConversation';

/** S12: the Coach tab. It never starts a conversation (COACH-7). */
export function CoachTemplate({ threadId, onOpenContext, onOpenThreads, ...conversation }: Omit<CoachConversationProps, 'overview' | 'onCardClosed'> & {
  /** Remounts the thread, so a draft or scroll position never carries into the next one. */
  threadId: string;
  overview: CoachOverviewViewModel;
  onOpenContext: () => void;
  onOpenThreads: () => void;
}) {
  // Not while a question is on its way: a card it brings back must land in the thread on screen.
  const started = conversation.model.status === 'ready' && conversation.model.items.length > 0 && !conversation.model.sending;
  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-bg">
      <CoachConversation key={threadId} {...conversation} onCardClosed={conversation.onNewThread} header={
        <View className="gap-1">
          <Text accessibilityRole="header" className="text-4xl font-semibold text-text">Coach</Text>
          <AiLabel onPress={onOpenContext} />
          <View className="flex-row flex-wrap gap-x-6">
            {started && <Pressable accessibilityRole="button" onPress={conversation.onNewThread} className="min-h-12 min-w-[44px] justify-center active:opacity-70">
              <Text className="text-base text-accent">Start a new thread</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" onPress={onOpenThreads} className="min-h-12 min-w-[44px] justify-center active:opacity-70">
              <Text className="text-base text-accent">Earlier conversations</Text>
            </Pressable>
          </View>
        </View>
      } />
    </SafeAreaView>
  );
}
