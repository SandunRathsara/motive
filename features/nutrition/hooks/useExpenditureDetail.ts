import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ExpenditureDetailContent } from '../nutrition.view-models';
import { nutritionReads } from '../services/nutrition-reads';
import { nutritionKeys } from './query-keys';
import { useNutritionInputs } from './useNutritionInputs';

export type ExpenditureDetailViewModel = { status: 'loading' | 'error' | 'ready'; content: ExpenditureDetailContent | null; retry: () => void };

export function useExpenditureDetail(): ExpenditureDetailViewModel {
  const inputs = useNutritionInputs();
  const query = useQuery({
    queryKey: [...nutritionKeys.expenditure, inputs.stamp], queryFn: () => nutritionReads.expenditure(), enabled: inputs.ready, placeholderData: keepPreviousData,
  });
  const failed = inputs.planUnavailable || query.isError;
  return {
    status: failed ? 'error' : query.data ? 'ready' : 'loading', content: failed ? null : query.data ?? null,
    retry: () => { if (inputs.planUnavailable) inputs.retry(); else void query.refetch(); },
  };
}
