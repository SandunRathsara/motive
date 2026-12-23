import { useEffect, useState } from 'react';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { foodKeys } from '@/features/food';
import { healthKeys } from '@/features/health';
import { useCurrentPlan } from '@/features/plan';
import { profileKeys } from '@/features/profile';
import { dayKey } from '@/lib/utils/time';

let stamps = 0;
/** A value that changes whenever the owner of `root` invalidates it. Not the clock: two changes can share a tick. */
const useStamp = (root: QueryKey) => useQuery({ queryKey: [...root, 'nutritionStamp'], queryFn: () => ++stamps, staleTime: Infinity }).data;

/** Today's day key; moves on at 04:00 while the app stays open. */
function useToday(): string {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = new Date(now);
    next.setHours(4, 0, 0, 0);
    if (next.getTime() <= now) next.setDate(next.getDate() + 1);
    const timer = setTimeout(() => setNow(Date.now()), next.getTime() - now);
    return () => clearTimeout(timer);
  }, [now]);
  return dayKey(now);
}

/**
 * Nutrition figures derive from food, weight, Profile and plan rows whose owners only invalidate their own keys.
 * This observes one key under each owner's root; together with the day and the current Plan Version they go into
 * nutrition's query keys, so any of those changes recomputes the figures without their owners knowing about it.
 */
export function useNutritionInputs() {
  const plan = useCurrentPlan();
  const planVersion = plan.data?.status === 'present' ? plan.data.version?.number ?? null : null;
  const inputs = [useStamp(foodKeys.intake), useStamp(foodKeys.drafts), useStamp(healthKeys.all), useStamp(profileKeys.all)];
  return {
    stamp: [useToday(), planVersion, ...inputs].join(':'),
    ready: planVersion !== null && inputs.every((stamp) => stamp !== undefined),
    planUnavailable: !plan.isPending && planVersion === null,
    retry: () => { void plan.refetch(); },
  };
}
