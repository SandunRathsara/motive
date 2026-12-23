import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { foodKeys } from '@/features/food';
import type { LoggedDayMarkValue } from '../nutrition.rules';
import type { LoggedDayContent } from '../nutrition.view-models';
import { nutritionReads } from '../services/nutrition-reads';
import { nutritionKeys } from './query-keys';
import { useNutritionInputs } from './useNutritionInputs';

export type LoggedDayViewModel = {
  status: 'loading' | 'error' | 'ready'; content: LoggedDayContent | null; busy: boolean; errorText: string | null;
  setMark: (mark: LoggedDayMarkValue | null) => void; retry: () => void;
};

/** One day's Logged Day status and marking (NUT-5). `day` is a `YYYY-MM-DD` key under the 04:00 boundary. */
export function useLoggedDay(day: string): LoggedDayViewModel {
  const client = useQueryClient();
  const inputs = useNutritionInputs();
  const query = useQuery({
    queryKey: [...nutritionKeys.day(day), inputs.stamp], queryFn: () => nutritionReads.loggedDay(day), enabled: inputs.ready,
    // Keep this day's text while it refreshes, but never show another day's.
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[2] === day ? previous : undefined,
  });
  const mutation = useMutation({
    mutationKey: nutritionKeys.mark,
    mutationFn: ({ day: target, mark }: { day: string; mark: LoggedDayMarkValue | null }) => nutritionReads.setMark(target, mark),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: nutritionKeys.all }), client.invalidateQueries({ queryKey: foodKeys.intake }),
    ]),
  });
  const failed = inputs.planUnavailable || query.isError;
  return {
    status: failed ? 'error' : query.data ? 'ready' : 'loading', content: failed ? null : query.data ?? null,
    busy: mutation.isPending,
    errorText: mutation.isError && mutation.variables.day === day ? 'Not saved. This day hasn’t been changed. Try again.' : null,
    setMark: (mark) => mutation.mutate({ day, mark }),
    retry: () => { if (inputs.planUnavailable) inputs.retry(); else void query.refetch(); },
  };
}
