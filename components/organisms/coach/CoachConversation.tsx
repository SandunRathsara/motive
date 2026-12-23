import { useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import type {
  Citation, CoachAccess, CoachCardAction, CoachCardOutcome, CoachConversationViewModel, CoachOverviewViewModel, CoachSendOutcome,
} from '@/features/coach';
import type { ConsentViewModel } from '@/features/consent';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { ConsentSheet } from '@/components/organisms/ConsentSheet';
import { CoachComposer } from './CoachComposer';
import { CoachMessages } from './CoachMessages';
import { CoachOverview } from './CoachOverview';
import { PlanChangeExplanationCard } from './PlanChangeExplanationCard';

export interface CoachConversationProps {
  model: CoachConversationViewModel;
  access: CoachAccess;
  /** Why the last send went nowhere, or a failed call. */
  noticeText: string | null;
  consent: ConsentViewModel;
  /** Shown while the coach can't answer; earlier threads and Plan Change threads leave it out. */
  overview?: CoachOverviewViewModel;
  onSend: (text: string) => Promise<CoachSendOutcome>;
  onAct: (action: CoachCardAction, itemId: string) => Promise<CoachCardOutcome>;
  onOpenCitation: (citation: Citation) => void;
  /** After Close on an Escalation Card. */
  onCardClosed: () => void;
  /** Leaves this thread for an empty one; also offered when the thread is closed. */
  onNewThread: () => void;
}

/** One thread with its composer in the thumb zone (UX-8). `readOnly` threads have neither composer nor New thread. */
export function CoachConversation({ header, readOnly = false, keyboardOffset = 0, ...props }: CoachConversationProps & {
  header?: ReactNode; readOnly?: boolean; keyboardOffset?: number;
}) {
  const { model, access, noticeText, consent, overview, onSend, onAct, onOpenCitation, onCardClosed, onNewThread } = props;
  const [asking, setAsking] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const shown = useRef('');
  const send = async (text: string) => {
    const outcome = await onSend(text);
    if (outcome === 'consentNeeded') setAsking(true);
    return outcome;
  };
  const act = async (action: CoachCardAction, itemId: string) => {
    const outcome = await onAct(action, itemId);
    if (outcome === 'consentNeeded') setAsking(true);
    if (outcome === 'closed') onCardClosed();
  };
  // Follows new messages only: opening evidence or more sources must not move the screen.
  const follow = () => {
    if (model.status !== 'ready' || model.items.length === 0) return;
    const latest = `${model.items.at(-1)?.id}:${model.sending}`;
    if (latest === shown.current) return;
    shown.current = latest;
    scroll.current?.scrollToEnd({ animated: false });
  };
  const ready = model.status === 'ready' ? model : null;
  const empty = ready?.items.length === 0;
  const composing = ready !== null && !readOnly && (ready.closed || access.state !== 'notConfigured');
  const explaining = overview !== undefined && ready !== null && !ready.closed
    && (access.state === 'notConfigured' || access.state === 'consentNeeded' || (access.state === 'offline' && empty));
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={keyboardOffset} className="flex-1">
      <ScrollView ref={scroll} testID="coach-thread" className="flex-1" contentContainerClassName="gap-5 px-6 pb-6 pt-4"
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" onContentSizeChange={follow}>
        {header}
        {model.status === 'loading' && <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your conversation…</Text>}
        {model.status === 'error' && <>
          <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read this conversation. Your record hasn’t been changed.</Text>
          <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
        </>}
        {ready && <>
          {overview && explaining && <CoachOverview model={overview} access={access} onTurnOn={() => setAsking(true)} />}
          {ready.anchor && <PlanChangeExplanationCard change={ready.anchor} />}
          {empty && readOnly && !ready.skippedText && <Text className="text-lg text-muted">This conversation couldn’t be found.</Text>}
          {empty && !readOnly && access.state === 'ready' && <Text className="text-lg text-muted">
            Ask why something changed or what your data says. The coach explains; it can’t change your plan.
          </Text>}
          {ready.skippedText && <Text className="text-base text-muted">{ready.skippedText}</Text>}
          <CoachMessages items={ready.items} sending={ready.sending} onOpenCitation={onOpenCitation} onCardAction={(action, id) => { void act(action, id); }} />
        </>}
      </ScrollView>
      {(composing || noticeText) && <View className="gap-2 border-t border-line-soft bg-bg px-6 pb-3 pt-3">
        <InlineNotice text={noticeText} />
        {composing && (ready.closed ? <>
          <Text className="text-base text-muted">This conversation is closed.</Text>
          <ActionButton testID="coach-new-thread" label="New thread" onPress={onNewThread} />
        </> : <>
          {/* In an empty thread the overview above already says why. */}
          {!noticeText && !(explaining && empty) && access.reasonText && <Text className="text-base text-muted">{access.reasonText}</Text>}
          <CoachComposer onSend={send} />
        </>)}
      </View>}
      {asking && <ConsentSheet model={consent} mode="ask" onClose={() => setAsking(false)} />}
    </KeyboardAvoidingView>
  );
}
