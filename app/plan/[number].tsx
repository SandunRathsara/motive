import { useLocalSearchParams } from 'expo-router';
import { PlanChangeTemplate } from '@/components/templates/PlanChangeTemplate';
import { usePlanChangeActions, usePlanChangeDetail } from '@/features/plan';

export default function PlanChangeRoute() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const model = usePlanChangeDetail(/^[1-9]\d*$/.test(number) ? Number(number) : null);
  const actions = usePlanChangeActions();
  return <PlanChangeTemplate model={model} actions={actions} />;
}
