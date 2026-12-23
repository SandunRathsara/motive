import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dayKey } from '@/lib/utils/time';
import { workoutService } from '../services/workout-service';
import { buildTrainingWeek, type TrainingWeekViewModel } from '../workouts.train-view';
import { toLoadable } from '../workouts.view-models';
import { workoutKeys } from './query-keys';
import { beginActiveSession } from './session-runtime';
import { useAppStateChange, useStartSession } from './shared';
import { useNow } from './useNow';
import { useWorkoutSyncRefresh } from './useWorkoutSyncRefresh';

/** S2: weekly progress, the next template, templates, recent sessions and Other Activity (SIG-9). */
export function useTrainingWeek() {
  const client = useQueryClient();
  const now = useNow();
  const query = useQuery({ queryKey: workoutKeys.overview(dayKey(now)), queryFn: () => workoutService.readOverview(Date.now()) });
  useWorkoutSyncRefresh();
  // The day may have changed while the app was in the background.
  useAppStateChange(useCallback((state) => {
    if (state === 'active') void client.invalidateQueries({ queryKey: workoutKeys.all });
  }, [client]));

  const { start, errorText } = useStartSession(query.data && (query.data.active?.id ?? null));
  const model: TrainingWeekViewModel = toLoadable(query, (data) => buildTrainingWeek({ ...data, now }));

  const startTemplate = useCallback(async (templateId: string): Promise<string | null> => {
    try { return (await start(templateId)).id; } catch { return null; }
  }, [start]);
  const resume = useCallback((): string | null => {
    const active = query.data?.active;
    if (!active) return null;
    beginActiveSession(active);
    return active.id;
  }, [query.data]);

  return { model, startTemplate, resume, errorText };
}
