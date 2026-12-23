import { useCallback } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { PlanTemplate } from '@/components/templates/PlanTemplate';
import { usePlanChangeActions, usePlanScreen } from '@/features/plan';

export default function PlanRoute() {
  const router = useRouter();
  const model = usePlanScreen();
  const actions = usePlanChangeActions();
  // As on Today: the change may be settled on its own screen, so a failure is only shown until this one is left.
  const { clearFailure } = actions;
  useFocusEffect(useCallback(() => clearFailure, [clearFailure]));
  return <PlanTemplate model={model} actions={actions}
    onOpenChange={(number) => router.push({ pathname: '/plan/[number]', params: { number: String(number) } })}
    onOpenExpenditure={() => router.push('/expenditure')} />;
}
