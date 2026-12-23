import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { escalationCard, type EscalationAction } from '@/features/safety';
import { useOnline } from '@/lib/native/connectivity';
import { dayKey } from '@/lib/utils/time';
import type { FoodOwner } from '../food.schemas';
import type { FuelDayViewModel } from '../food.types';
import { foodErrorText, fuelDayContent } from '../food.view-models';
import { foodService } from '../services/food';
import { foodKeys } from './query-keys';
import { useNow } from './useNow';

/** S7 for one day (FOOD-11). `date` is a route param, so anything but a past or current day key means today. */
export function useFuelDay(date?: string) {
  const online = useOnline();
  const today = dayKey(useNow());
  const parsed = z.iso.date().safeParse(date);
  const day = parsed.success && parsed.data <= today ? parsed.data : today;
  const query = useQuery({ queryKey: foodKeys.day(day, today), queryFn: () => foodService.readDay(day, today) });
  const action = useMutation({ mutationKey: ['food', 'dayAction'], mutationFn: (work: () => Promise<unknown>) => work() });
  const model: FuelDayViewModel = query.isPending ? { status: 'loading' }
    : !query.data ? { status: 'error', retry: () => { void query.refetch(); } }
      : { status: 'ready', ...fuelDayContent(query.data, { today, online, cardFor: (sign) => escalationCard(sign, 'foodText') }) };
  return {
    model, day, today, errorText: foodErrorText(action.error),
    retry: (draftId: string) => action.mutate(() => foodService.retry(draftId)),
    discard: (draftId: string) => action.mutate(() => foodService.discard(draftId)),
    safetyAction: (owner: FoodOwner, choice: EscalationAction) => action.mutate(() => foodService.safetyAction(owner, choice)),
  };
}
