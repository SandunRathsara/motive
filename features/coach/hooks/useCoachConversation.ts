import { useState } from 'react';
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query';
import { usePlanChange } from '@/features/plan';
import { dial, escalationCard, type EscalationCardViewModel } from '@/features/safety';
import type { Citation } from '../coach.schemas';
import type { CoachCardAction, CoachCardOutcome, CoachConversationViewModel, CoachSendOutcome } from '../coach.types';
import { blockedText, buildItems, explainedChange, skippedText, sourceKey, unsavedCardItem } from '../coach.view-models';
import { coachRepository, coachService } from '../services/coach';
import type { SendResult } from '../services/coach-service';
import { missingMeals, missingSessions } from '../services/coach-sources';
import { coachKeys } from './query-keys';
import { useCoachAccess } from './useCoachAccess';

async function readConversation(threadId: string) {
  const [thread, messages] = await Promise.all([coachRepository.getThread(threadId), coachRepository.listMessages(threadId)]);
  return { thread, messages: messages.rows, skippedCount: messages.skippedCount };
}

/** Cited sessions and meals that are gone. A failed check leaves a chip open; its own screen then says what is wrong. */
function useMissingSources(citations: readonly Citation[]): ReadonlySet<string> {
  const sessions = citations.filter(({ kind }) => kind === 'session'), meals = citations.filter(({ kind }) => kind === 'meal');
  const gone = useQuery({ queryKey: coachKeys.missingSessions(sessions.map(sourceKey)), queryFn: () => missingSessions(sessions), enabled: sessions.length > 0 });
  const eaten = useQuery({ queryKey: coachKeys.missingMeals(meals.map(sourceKey)), queryFn: () => missingMeals(meals), enabled: meals.length > 0 });
  return new Set([...(gone.data ?? []), ...(eaten.data ?? [])]);
}

/** One Coach Thread: its messages, and the only two ways to send (a question, or "That's not what I meant"). */
export function useCoachConversation({ threadId, planChangeNumber = null, readOnly = false }: {
  threadId: string; planChangeNumber?: number | null; readOnly?: boolean;
}) {
  const access = useCoachAccess();
  const query = useQuery({ queryKey: coachKeys.thread(threadId), queryFn: () => readConversation(threadId) });
  const anchorNumber = query.data?.thread?.planChangeNumber ?? planChangeNumber;
  const anchor = usePlanChange(anchorNumber);
  const missingSources = useMissingSources((query.data?.messages ?? []).flatMap((message) => (message.kind === 'answer' ? message.citations : [])));
  const mutationKey = coachKeys.sendIn(threadId);
  const sending = useIsMutating({ mutationKey }) > 0;
  const send = useMutation({ mutationKey, mutationFn: (input: { text: string; onCommitted: () => void }) => coachService.send({ threadId, planChangeNumber, ...input }) });
  const override = useMutation({ mutationKey, mutationFn: (cardId: string) => coachService.override(cardId) });
  // Tied to its thread, so a new thread never opens with the last one's notice or card.
  const [local, setLocal] = useState<{ threadId: string; noticeText: string | null; unsavedCard: EscalationCardViewModel | null }>({ threadId, noticeText: null, unsavedCard: null });
  const { noticeText, unsavedCard } = local.threadId === threadId ? local : { noticeText: null, unsavedCard: null };
  const show = (noticeText: string | null, unsavedCard: EscalationCardViewModel | null = null) => setLocal({ threadId, noticeText, unsavedCard });

  const settle = (result: SendResult, committed: boolean): CoachSendOutcome => {
    if (result.status === 'escalated' && !result.saved) { show(null, result.card); return 'kept'; }
    if (result.status !== 'blocked') return 'committed';
    if (result.reason === 'consentRequired') return 'consentNeeded';
    show(blockedText(result.reason, committed));
    return 'kept';
  };

  let model: CoachConversationViewModel;
  if (query.isPending || (anchorNumber !== null && anchor.status === 'loading')) model = { status: 'loading' };
  else if (query.isError || (anchorNumber !== null && anchor.status === 'error')) model = { status: 'error', retry: () => { void query.refetch(); } };
  else {
    const { thread, messages, skippedCount } = query.data;
    const items = buildItems({ thread, messages, anchor: anchor.value, access, sending, readOnly, missingSources, cardFor: escalationCard });
    model = {
      status: 'ready', anchor: anchor.value && explainedChange(anchor.value), sending, skippedText: skippedText(skippedCount, 'message'),
      items: unsavedCard ? [...items, unsavedCardItem(unsavedCard)] : items, closed: unsavedCard !== null || (thread !== null && thread.closedAt !== null),
    };
  }
  return {
    model, access, noticeText,
    /** Resolves when the question is in the record, not when the answer arrives; `kept` leaves the draft in the composer. */
    send: (text: string) => new Promise<CoachSendOutcome>((resolve) => {
      let committed = false;
      show(null);
      send.mutateAsync({ text, onCommitted: () => { committed = true; resolve('committed'); } })
        .then((result) => resolve(settle(result, committed)), () => { show(blockedText('notSaved', committed)); resolve('kept'); });
    }),
    async act(action: CoachCardAction, itemId: string): Promise<CoachCardOutcome> {
      switch (action) {
        case 'callEmergency': case 'callCrisis':
          try { await dial(action === 'callEmergency' ? 'emergency' : 'crisis'); }
          catch { setLocal({ threadId, unsavedCard, noticeText: 'The call couldn’t be started from here. Dial the number in the Phone app.' }); }
          return 'done';
        case 'notWhatIMeant': {
          show(null);
          try { return settle(await override.mutateAsync(itemId), true) === 'consentNeeded' ? 'consentNeeded' : 'done'; }
          catch { show(blockedText('notSaved', true)); return 'done'; }
        }
        case 'close': case 'dismiss': show(null); return 'closed';
      }
    },
  };
}
