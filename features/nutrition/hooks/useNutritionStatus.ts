import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { NutritionStatusContent } from '../nutrition.view-models';
import { nutritionReads } from '../services/nutrition-reads';
import { nutritionKeys } from './query-keys';
import { useNutritionInputs } from './useNutritionInputs';

export type NutritionStatusViewModel = NutritionStatusContent & { failed: boolean; retry: () => void };

/** Today's Under-Floor notice, rate of gain and whether the "starting estimate" label still applies (ONB-2). */
export function useNutritionStatus(): NutritionStatusViewModel {
  const inputs = useNutritionInputs();
  const query = useQuery({
    queryKey: [...nutritionKeys.status, inputs.stamp], queryFn: () => nutritionReads.status(), enabled: inputs.ready, placeholderData: keepPreviousData,
  });
  // A failed refresh hides the last figures: an outdated Under-Floor state must not read as current.
  const content = query.isError ? undefined : query.data;
  return {
    underFloorText: content?.underFloorText ?? null, rateOfGain: content?.rateOfGain ?? null, estimateReviewed: query.data?.estimateReviewed ?? false,
    failed: query.isError, retry: () => { void query.refetch(); },
  };
}
