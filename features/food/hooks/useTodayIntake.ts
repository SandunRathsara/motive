import { useQuery } from '@tanstack/react-query';
import { dayKey } from '@/lib/utils/time';
import { shiftDay } from '../food.format';
import type { TodayIntakeViewModel } from '../food.types';
import { todayIntakeContent } from '../food.view-models';
import { foodService } from '../services/food';
import { foodKeys } from './query-keys';
import { useNow } from './useNow';

/** Today's intake element (TODAY-1, TODAY-6). Reads the local record only, so it never waits on the network. */
export function useTodayIntake(): TodayIntakeViewModel {
  const today = dayKey(useNow());
  const query = useQuery({ queryKey: foodKeys.today(today), queryFn: () => foodService.readToday(today, shiftDay(today, -1)) });
  if (query.isPending) return { status: 'loading' };
  // A failed refresh hides the last totals: they must not read as current.
  if (query.isError || !query.data) return { status: 'error', retry: () => { void query.refetch(); } };
  return { status: 'ready', ...todayIntakeContent(query.data) };
}
