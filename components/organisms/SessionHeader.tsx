import { Pressable, ScrollView, Text, View } from 'react-native';
import type { ActiveSessionContent, ChatViewModel } from '@/features/workouts';
import { DeloadBadge } from '@/components/atoms/DeloadBadge';
import { ElapsedTimer } from '@/components/molecules/ElapsedTimer';
import { RestBar } from './RestBar';

/**
 * Pinned above the chat: the exercise in progress, where it stands, the timers, and Finish, which stays
 * reachable at any point (TRN-3). A finished session being corrected shows its name and no timers. At the largest
 * text sizes it scrolls within its own share of the screen instead of pushing the dock off the bottom.
 */
export function SessionHeader({ session, current, now, onChangeExercise, onFinish, onAddThirty, onSkipRest }: {
  session: Pick<ActiveSessionContent, 'templateName' | 'active' | 'startedAt' | 'progressText' | 'deload' | 'rest'>;
  current: ChatViewModel['current'];
  now: () => number;
  onChangeExercise: () => void;
  onFinish: () => void;
  onAddThirty: () => void;
  onSkipRest: () => void;
}) {
  return (
    <ScrollView alwaysBounceVertical={false} keyboardShouldPersistTaps="handled" className="max-h-[40%] grow-0 border-b border-line-soft"
      contentContainerClassName="gap-2 px-4 pb-3 pt-2">
      <View className="flex-row flex-wrap items-center gap-x-3">
        {current ? (
          <Pressable accessibilityRole="button" accessibilityLabel={current.name} accessibilityHint="Changes the exercise" onPress={onChangeExercise}
            className="min-h-14 min-w-[45%] flex-1 flex-row items-center gap-2 active:opacity-70">
            <Text className="shrink text-xl font-semibold text-text">{current.name}</Text>
            <Text accessibilityElementsHidden importantForAccessibility="no" className="text-base text-info">▾</Text>
          </Pressable>
        ) : <Text accessibilityRole="header" className="min-w-[45%] flex-1 text-xl font-semibold text-text">{session.templateName}</Text>}
        {session.active && <ElapsedTimer startedAt={session.startedAt} now={now} />}
        {session.active && (
          <Pressable testID="finish-session" accessibilityRole="button" accessibilityLabel="Finish now" accessibilityHint="Ends the session and shows its summary"
            onPress={onFinish} className="min-h-14 min-w-[56px] items-center justify-center rounded-md border border-line bg-surface px-4 active:opacity-70">
            <Text className="text-base text-text">Finish</Text>
          </Pressable>
        )}
      </View>
      <View className="flex-row flex-wrap items-center gap-x-3">
        {current && <Text className="text-base text-text">{current.setText}</Text>}
        <Text className="text-base text-muted">{session.progressText}</Text>
        {session.deload && <DeloadBadge />}
        {!session.active && <Text className="text-base text-muted">Finished session</Text>}
      </View>
      {session.active && session.rest && (
        <RestBar deadlineMs={session.rest.deadlineMs} durationSeconds={session.rest.durationSeconds} now={now}
          onAddThirty={onAddThirty} onSkip={onSkipRest} />
      )}
    </ScrollView>
  );
}
