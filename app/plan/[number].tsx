import { useLocalSearchParams, useRouter } from 'expo-router';
import { AskCoachAction } from '@/components/organisms/coach/AskCoachAction';
import { PlanChangeTemplate } from '@/components/templates/PlanChangeTemplate';
import { useAskCoach } from '@/features/coach';
import { useConsent } from '@/features/consent';
import { usePlanChangeActions, usePlanChangeDetail } from '@/features/plan';

export default function PlanChangeRoute() {
  const router = useRouter();
  const { number } = useLocalSearchParams<{ number: string }>();
  const planChange = /^[1-9]\d*$/.test(number) ? Number(number) : null;
  const model = usePlanChangeDetail(planChange);
  const actions = usePlanChangeActions();
  const ask = useAskCoach(planChange);
  const consent = useConsent('aiCoach');
  return <PlanChangeTemplate model={model} actions={actions}
    askCoach={planChange !== null && <AskCoachAction model={ask} consent={consent}
      onAsk={() => router.push({ pathname: '/coach/thread', params: { planChange: String(planChange) } })} />} />;
}
