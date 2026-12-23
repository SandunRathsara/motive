import { useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { CoachThreadTemplate } from '@/components/templates/CoachThreadTemplate';
import { citationHref, createCoachId, useCoachConversation } from '@/features/coach';
import { useConsent } from '@/features/consent';

/** `id` reads an earlier thread; `planChange` starts one about that Plan Change (PLAN-4). */
export default function CoachThreadRoute() {
  const router = useRouter();
  const { id, planChange } = useLocalSearchParams<{ id?: string; planChange?: string }>();
  const [newId, setNewId] = useState(createCoachId);
  const planChangeNumber = /^[1-9]\d*$/.test(planChange ?? '') ? Number(planChange) : null;
  const readOnly = Boolean(id);
  const threadId = id || newId;
  const conversation = useCoachConversation({ threadId, planChangeNumber, readOnly });
  const consent = useConsent('aiCoach');
  if (!id && planChangeNumber === null) return <Redirect href="/coach" />;
  return <CoachThreadTemplate key={threadId} readOnly={readOnly} model={conversation.model} access={conversation.access} noticeText={conversation.noticeText} consent={consent}
    onSend={conversation.send} onAct={conversation.act} onOpenCitation={(citation) => router.push(citationHref(citation))}
    onNewThread={() => setNewId(createCoachId())}
    onCardClosed={() => router.back()} onOpenContext={() => router.push('/coach/context')} />;
}
