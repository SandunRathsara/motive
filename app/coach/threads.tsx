import { useRouter } from 'expo-router';
import { CoachThreadsTemplate } from '@/components/templates/CoachThreadsTemplate';
import { useCoachThreads } from '@/features/coach';

export default function CoachThreadsRoute() {
  const router = useRouter();
  return <CoachThreadsTemplate model={useCoachThreads()} onOpen={(id) => router.push({ pathname: '/coach/thread', params: { id } })} />;
}
