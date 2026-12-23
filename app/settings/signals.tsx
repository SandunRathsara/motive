import { useRouter } from 'expo-router';
import { HealthReadStateTemplate } from '@/components/templates/HealthReadStateTemplate';
import { SignalsTemplate } from '@/components/templates/SignalsTemplate';
import { useConnectHealth, useHealthRefresh, useSignals } from '@/features/health';
import { useHealthLinkTexts } from '@/features/workouts';

export default function SignalsRoute() {
  const router = useRouter();
  const query = useSignals();
  const refresh = useHealthRefresh();
  const connect = useConnectHealth();
  const workoutLinks = useHealthLinkTexts();
  if (!query.data) return <HealthReadStateTemplate title="Health Signals" failed={query.isError} onRetry={() => { void query.refetch(); }} />;
  // Each attempt replaces the last one's message, whichever of the two it came from.
  return <SignalsTemplate model={query.data} workoutLinks={workoutLinks} refreshing={refresh.isPending} connecting={connect.isPending}
    feedbackText={query.isError ? 'Couldn’t refresh cached signals. Showing the last loaded values.' : refresh.errorText ?? connect.errorText}
    onRefresh={() => { connect.reset(); refresh.mutate(); }} onConnect={() => { refresh.reset(); connect.mutate(); }}
    onOpenSignal={(type) => router.push({ pathname: '/settings/signal/[type]', params: { type } })} />;
}
