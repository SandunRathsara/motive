import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { CoachConversationViewModel } from '../coach.types';
import { createCoachId } from '../services/coach-repository';
import { coachRepository } from '../services/coach';
import { coachKeys } from './query-keys';
import { useCoachConversation } from './useCoachConversation';

/** Coach tab: the newest thread, or the empty one New thread opened. An empty thread isn't stored until its first message. */
export function useCoachTab() {
  const latest = useQuery({ queryKey: coachKeys.latest, queryFn: () => coachRepository.latestThread() });
  const [fresh, setFresh] = useState<{ id: string; replaces: string | null }>(() => ({ id: createCoachId(), replaces: null }));
  const latestId = latest.data?.id ?? null;
  const threadId = latestId === null || latestId === fresh.id || latestId === fresh.replaces ? fresh.id : latestId;
  const conversation = useCoachConversation({ threadId });
  // A failed refetch keeps the thread on screen: it may end with an Escalation Card.
  const model: CoachConversationViewModel = latest.data !== undefined ? conversation.model
    : latest.isPending ? { status: 'loading' } : { status: 'error', retry: () => {
      void latest.refetch();
      // The same failure usually hit the thread's own read; one tap recovers both.
      if (conversation.model.status === 'error') conversation.model.retry();
    } };
  return { ...conversation, model, threadId, newThread: () => setFresh({ id: createCoachId(), replaces: latestId }) };
}
