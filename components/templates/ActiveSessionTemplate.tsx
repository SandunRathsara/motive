import { KeyboardAvoidingView, Text, View } from 'react-native';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ActiveSessionActions, ActiveSessionViewModel, ChatAnswer } from '@/features/workouts';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SessionDock } from '@/components/organisms/SessionDock';
import { SessionHeader } from '@/components/organisms/SessionHeader';
import { SessionThread } from '@/components/organisms/SessionThread';
import { UndoToast } from '@/components/organisms/UndoToast';

type UndoProps = Parameters<typeof UndoToast>[0];

/**
 * S3: the active session as a chat (also used to correct a finished one, G9). The header is pinned, the
 * thread scrolls, and the answers are docked in the thumb zone (UX-8). The undo toast sits above the dock, so
 * the primary tile stays put. Nothing blocks: logging continues during rest (UX-10, TRN-7).
 */
export function ActiveSessionTemplate({ model, actions, errorText, undo, now = Date.now, onAnswer, onDone, onDeleteSession, onOpenHistory }: {
  model: ActiveSessionViewModel;
  actions: Pick<ActiveSessionActions, 'touch' | 'addThirtySeconds' | 'skipRest'>;
  /** Calm "Not saved" copy from the last failed commit (set, finish or delete). */
  errorText?: string;
  undo: Pick<UndoProps, 'offer' | 'errorText' | 'onUndo'>;
  /** Wall clock for the elapsed timer and rest; tests inject a fixed one. */
  now?: () => number;
  /** Every tap in the chat. The route handles `finish`, which navigates to the summary. */
  onAnswer: (answer: ChatAnswer) => void;
  /** Leave a finished session that was being corrected. */
  onDone: () => void;
  onDeleteSession: () => void;
  onOpenHistory?: (exerciseId: string) => void;
}) {
  const headerHeight = useHeaderHeight();
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1 bg-bg">
      {model.status === 'loading' ? (
        <View className="flex-1 p-6"><Text className="text-lg text-muted">Loading your session…</Text></View>
      ) : model.status === 'error' ? (
        <View className="flex-1 gap-4 p-6">
          <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your session. Nothing was changed.</Text>
          <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
        </View>
      ) : (
        <>
          <SessionHeader session={model} current={model.chat.current} now={now} onChangeExercise={() => onAnswer({ type: 'browse' })}
            onFinish={() => onAnswer({ type: 'finish' })} onAddThirty={actions.addThirtySeconds} onSkipRest={actions.skipRest} />
          {/* The dock rides above the numeric keypad; the thread gives up the room. */}
          <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} className="flex-1">
            <View testID="active-session" onTouchStart={() => actions.touch()} className="flex-1">
              <SessionThread title={model.templateName} items={model.chat.thread} prompt={model.chat.prompt} active={model.active} now={now}
                onAnswer={onAnswer} onAddThirty={actions.addThirtySeconds} onSkipRest={actions.skipRest}
                onOpenHistory={onOpenHistory} onDeleteSession={onDeleteSession} />
              {/* Undo is about the last set, so touching it does not start the next one's timer (D1). */}
              <View onTouchStart={(event) => event.stopPropagation()}>
                <UndoToast offer={undo.offer} errorText={undo.errorText} onUndo={undo.onUndo} className="mx-4 mb-2" />
              </View>
              <View testID="session-dock" className="max-h-[65%] shrink gap-2 border-t border-line-soft bg-bg px-4 pb-2 pt-3">
                <InlineNotice text={errorText} error />
                {model.chat.dock
                  ? <SessionDock dock={model.chat.dock} busy={model.chat.busy} onAnswer={onAnswer} />
                  : <ActionButton label="Done" onPress={onDone} />}
              </View>
            </View>
          </KeyboardAvoidingView>
        </>
      )}
    </SafeAreaView>
  );
}
