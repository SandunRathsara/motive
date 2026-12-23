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
  const action = useMutation({ mutationKey: ['food', 'dayAction'], mutationFn: ({ work }: { day: string; work: () => Promise<unknown> }) => work() });
  const act = (work: () => Promise<unknown>) => action.mutate({ day, work });
  const model: FuelDayViewModel = query.isPending ? { status: 'loading' }
    // A failed refresh hides the last totals: they must not read as current.
    : query.isError || !query.data ? { status: 'error', retry: () => { void query.refetch(); } }
      : { status: 'ready', ...fuelDayContent(query.data, { today, online, cardFor: (sign) => escalationCard(sign, 'foodText') }) };
  return {
    model, day, today, 
    /** Only on the day it happened on: another day's rows have nothing to do with it. */
    errorText: action.variables?.day === day ? foodErrorText(action.error) : null,
    retry: (draftId: string) => act(() => foodService.retry(draftId)),
    discard: (draftId: string) => act(() => foodService.discard(draftId)),
    safetyAction: (owner: FoodOwner, choice: EscalationAction) => act(() => foodService.safetyAction(owner, choice)),
  };
}
