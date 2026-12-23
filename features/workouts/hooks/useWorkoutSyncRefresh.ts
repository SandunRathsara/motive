import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getHealthSync } from '@/features/health';
import { workoutKeys } from './query-keys';

/** Links and Other Activity are derived on read (SIG-9), so a Health workout commit makes training reads stale. */
export function useWorkoutSyncRefresh(): void {
  const client = useQueryClient();
  useEffect(() => getHealthSync().onCommitted((types) => {
    if (types.includes('workout')) void client.invalidateQueries({ queryKey: workoutKeys.all });
  }), [client]);
}
