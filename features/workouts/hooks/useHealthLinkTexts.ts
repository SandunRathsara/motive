import { useQuery } from '@tanstack/react-query';
import { readHealthLinkTexts } from '../services/health-links';
import { workoutKeys } from './query-keys';
import { useWorkoutSyncRefresh } from './useWorkoutSyncRefresh';

/** For S10: "Linked to Full Body" or "Other Activity" by Health workout id; empty until read. */
export function useHealthLinkTexts(): Record<string, string> {
  useWorkoutSyncRefresh();
  return useQuery({ queryKey: workoutKeys.healthLinks, queryFn: () => readHealthLinkTexts() }).data ?? {};
}
