import { useRouter } from 'expo-router';
import { PlanTemplate } from '@/components/templates/PlanTemplate';
import { usePlanChangeActions, usePlanScreen } from '@/features/plan';

export default function PlanRoute() {
  const router = useRouter();
  const model = usePlanScreen();
  const actions = usePlanChangeActions();
  return <PlanTemplate model={model} actions={actions}
    onOpenChange={(number) => router.push({ pathname: '/plan/[number]', params: { number: String(number) } })}
    onOpenExpenditure={() => router.push('/expenditure')} />;
}
