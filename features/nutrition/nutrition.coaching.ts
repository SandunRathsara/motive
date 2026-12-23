import type { DayRange } from '@/lib/contracts/day-intake';
import { notBuilt } from '@/lib/contracts/not-built';

// CONTRACT STUB (slice 10 replaces the body; signature is pinned for slice 11).
export interface NutritionCoachingContext {
  loggedDays: readonly { day: string; logged: boolean | null }[];
  expenditureKcal: number | null;
  /** For example "11 of 14 Logged Days, 5 of 8 weigh-ins"; null when the estimate is known. */
  insufficient: string | null;
  adherence: string | null;
  lastReview: string | null;
}
export const getNutritionCoachingContext = (_range: DayRange): Promise<NutritionCoachingContext> => notBuilt('nutrition.getCoachingContext');
