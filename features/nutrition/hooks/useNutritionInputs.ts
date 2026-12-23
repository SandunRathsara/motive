import { useQuery } from '@tanstack/react-query';
import { foodKeys } from '@/features/food';
import { useCurrentPlan } from '@/features/plan';

/**
 * Nutrition figures derive from food and plan rows whose owners only invalidate their own keys. This observes one
 * key under food's intake root plus the current Plan Version; both go into nutrition's query keys, so a confirmed
 * meal or an applied target recomputes them without either feature knowing about nutrition.
 */
export function useNutritionInputs() {
  const intake = useQuery({ queryKey: [...foodKeys.intake, 'nutritionStamp'], queryFn: () => Date.now(), staleTime: Infinity });
  const plan = useCurrentPlan();
  const planVersion = plan.data?.status === 'present' ? plan.data.version?.number ?? null : null;
  return {
    stamp: `${intake.data ?? ''}:${planVersion ?? ''}`,
    ready: intake.data !== undefined && planVersion !== null,
    planUnavailable: !plan.isPending && planVersion === null,
    retry: () => { void plan.refetch(); },
  };
}
