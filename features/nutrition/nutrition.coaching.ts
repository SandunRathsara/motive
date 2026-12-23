import type { DayRange } from '@/lib/contracts/day-intake';
import { dayKey } from '@/lib/utils/time';
import { formatKcal, plural } from './nutrition.format';
import { reviewResultViewModel, shortfallText } from './nutrition.view-models';
import { nutritionReads } from './services/nutrition-reads';

export interface NutritionCoachingContext {
  /** `logged` is null while a day is unknown: nothing logged, or still open. */
  loggedDays: readonly { day: string; logged: boolean | null }[];
  expenditureKcal: number | null;
  /** For example "11 of 14 Logged Days, 5 of 8 weigh-ins"; null when the estimate is known. */
  insufficient: string | null;
  adherence: string | null;
  lastReview: string | null;
}

/** Aggregates only, for the Coaching Context (AI-1). `range` is inclusive and may include today. */
export const getNutritionCoachingContext = (range: DayRange): Promise<NutritionCoachingContext> => nutritionReads.withContext(async (context) => {
  const days = await context.readDays(range);
  const logged = days.filter((day) => day.status === 'logged' && day.day < context.today);
  const average = (value: (day: typeof logged[number]) => number) => logged.reduce((sum, day) => sum + value(day), 0) / logged.length;
  // A partial protein total that already reaches the floor is known to reach it; one below it stays unknown.
  const reachedProtein = logged.filter(({ intake, proteinFloorG }) => intake.totals.proteinG.known >= proteinFloorG).length;
  const unknownProtein = logged.filter(({ intake, proteinFloorG }) => intake.totals.proteinG.known < proteinFloorG && intake.totals.proteinG.unknownCount > 0).length;
  const { estimate, reviews: [latest] } = context;
  const result = latest && reviewResultViewModel(latest, dayKey(latest.ranAt));
  return {
    loggedDays: days.map(({ day, status }) => ({ day, logged: status === 'noEntries' || day >= context.today ? null : status === 'logged' })),
    expenditureKcal: estimate.status === 'known' ? Math.round(estimate.rawKcal) : null,
    insufficient: estimate.status === 'known' ? null : shortfallText(estimate),
    adherence: logged.length
      ? `Average ${formatKcal(average((day) => day.kcal))} logged against an average target of ${formatKcal(average((day) => day.targetKcal))}, over ${plural(logged.length, 'Logged Day')}. Protein floor reached on ${reachedProtein}${unknownProtein ? `, unknown on ${unknownProtein}` : ''}`
      : null,
    lastReview: result ? [`${result.dateText}: ${result.headline}`, ...result.details].join('. ') : null,
  };
});
