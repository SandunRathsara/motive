import { useRouter } from 'expo-router';
import { CoachTemplate } from '@/components/templates/CoachTemplate';
import { citationHref, useCoachOverview, useCoachTab } from '@/features/coach';
import { useConsent } from '@/features/consent';

export default function CoachRoute() {
  const router = useRouter();
  const coach = useCoachTab();
  const overview = useCoachOverview();
  const consent = useConsent('aiCoach');
  return <CoachTemplate threadId={coach.threadId} model={coach.model} access={coach.access} noticeText={coach.noticeText} overview={overview} consent={consent}
    onSend={coach.send} onAct={coach.act} onNewThread={coach.newThread} onOpenCitation={(citation) => router.push(citationHref(citation))}
    onOpenContext={() => router.push('/coach/context')} onOpenThreads={() => router.push('/coach/threads')} />;
}
