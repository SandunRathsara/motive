import { useState } from 'react';
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query';
import { usePlanChange } from '@/features/plan';
import { dial, escalationCard, type EscalationCardViewModel } from '@/features/safety';
import type { Citation } from '../coach.schemas';
import type { CoachCardAction, CoachCardOutcome, CoachConversationViewModel, CoachSendOutcome } from '../coach.types';
import { blockedText, buildItems, explainedChange, heldCardItem, skippedText, sourceKey } from '../coach.view-models';
import { coachRepository, coachService } from '../services/coach';
import type { SendResult } from '../services/coach-service';
import { missingMeals, missingSessions } from '../services/coach-sources';
import { coachKeys } from './query-keys';
import { useCoachAccess } from './useCoachAccess';

interface Local { noticeText: string | null; held: { card: EscalationCardViewModel; saved: boolean } | null }
const emptyLocal: Local = { noticeText: null, held: null };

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
  const override = useMutation({ mutationKey, mutationFn: ({ cardId, onCommitted }: { cardId: string; onCommitted: () => void }) => coachService.override(cardId, onCommitted) });
  // Kept per thread, so one thread's late result never touches another's notice or card.
  const [locals, setLocals] = useState<Readonly<Record<string, Local>>>({});
  const { noticeText, held } = locals[threadId] ?? emptyLocal;
  const update = (changes: Partial<Local>) => setLocals((all) => ({ ...all, [threadId]: { ...(all[threadId] ?? emptyLocal), ...changes } }));

  const settle = (result: SendResult, committed: boolean): CoachSendOutcome => {
    if (result.status === 'escalated') {
      update({ noticeText: null, held: { card: result.card, saved: result.saved } });
      return result.saved ? 'committed' : 'kept';
    }
    if (result.status !== 'blocked') return 'committed';
    if (result.reason === 'consentRequired') return 'consentNeeded';
    update({ noticeText: blockedText(result.reason, committed) });
    return 'kept';
  };

  // A stored card shows from the record; a held one stands in when it couldn't be saved or can't be read back.
  const recordedClosed = (query.data?.thread?.closedAt ?? null) !== null;
  const card = held && (!held.saved || (query.isError && !recordedClosed)) ? held : null;
  let model: CoachConversationViewModel;
  if (!card && (query.isPending || (anchorNumber !== null && anchor.status === 'loading'))) model = { status: 'loading' };
  else if (!card && !recordedClosed && query.isError) model = { status: 'error', retry: () => { void query.refetch(); } };
  else {
    const { thread, messages, skippedCount } = query.data ?? { thread: null, messages: [], skippedCount: 0 };
    // An unreadable Plan Change never hides the thread; its fallbacks then say "insufficient data".
    const items = buildItems({ thread, messages, anchor: anchor.value, access, sending, readOnly, missingSources, cardFor: escalationCard });
    model = {
      status: 'ready', anchor: anchor.value && explainedChange(anchor.value), sending, skippedText: skippedText(skippedCount, 'message'),
      items: card ? [...items, heldCardItem(card)] : items, closed: card !== null || recordedClosed,
    };
  }
  return {
    model, access, noticeText,
    /** Resolves when the question is in the record, not when the answer arrives; `kept` leaves the draft in the composer. */
    send: (text: string) => new Promise<CoachSendOutcome>((resolve) => {
      let committed = false;
      update(emptyLocal);
      send.mutateAsync({ text, onCommitted: () => { committed = true; resolve('committed'); } })
        .then((result) => resolve(settle(result, committed)), () => { update({ noticeText: blockedText('notSaved', committed) }); resolve('kept'); });
    }),
    async act(action: CoachCardAction, itemId: string): Promise<CoachCardOutcome> {
      switch (action) {
        case 'callEmergency': case 'callCrisis':
          try { await dial(action === 'callEmergency' ? 'emergency' : 'crisis'); }
          catch { update({ noticeText: 'The call couldn’t be started from here. Dial the number in the Phone app.' }); }
          return 'done';
        case 'notWhatIMeant': {
          let committed = false;
          update(emptyLocal);
          try {
            const result = await override.mutateAsync({ cardId: itemId, onCommitted: () => { committed = true; } });
            return settle(result, committed) === 'consentNeeded' ? 'consentNeeded' : 'done';
          } catch { update({ noticeText: blockedText('notSaved', committed) }); return 'done'; }
        }
        case 'close': case 'dismiss': update(emptyLocal); return 'closed';
      }
    },
  };
}
