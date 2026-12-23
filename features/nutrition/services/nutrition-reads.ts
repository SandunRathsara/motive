import { requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import { dayKey } from '@/lib/utils/time';
import { NutritionReviewError } from '../nutrition.errors';
import { formatDay, formatKcal } from '../nutrition.format';
import { rateOfGainStatus, type LoggedDayMarkValue } from '../nutrition.rules';
import {
  excludedTexts, figureRows, goalRateText, loggedDayContent, rateOfGainViewModel, reviewResultViewModel, shortfallText, underFloorText,
  type ExpenditureDetailContent, type LoggedDayContent, type NutritionStatusContent,
} from '../nutrition.view-models';
import { readNutritionContext, type NutritionContext } from './nutrition-context';
import { createNutritionRepository } from './nutrition-repository';

/** Reads and marks behind the screens. Every read derives from one consistent record snapshot. */
export function createNutritionReads(options: { connection?: SqlExecutor; now?: () => number } = {}) {
  const db = () => options.connection ?? requireRecord();
  const now = options.now ?? Date.now;
  // Async, so a closed record rejects instead of throwing at a caller that is starting several reads at once.
  const withContext = async <T>(work: (context: NutritionContext) => T | Promise<T>): Promise<T> => db().transaction(async (tx: SqlConnection) => {
    const context = await readNutritionContext(tx, now());
    if (!context) throw new NutritionReviewError('invalidRecord');
    return work(context);
  });
  return {
    withContext,
    loggedDay: (day: string): Promise<LoggedDayContent> => withContext(async (context) => {
      const [entry] = await context.readDays({ from: day, to: day });
      if (!entry) throw new NutritionReviewError('readFailed');
      return loggedDayContent(entry.status, entry.mark, day === context.today, entry.reasons.slice(1));
    }),
    setMark: (day: string, mark: LoggedDayMarkValue | null) => createNutritionRepository(options.connection).setMark(day, mark, now()),
    status: (): Promise<NutritionStatusContent> => withContext(({ underFloor, floor, selection, reviews, previousEstimate }) => {
      const latestKnown = reviews.find((review) => review.smoothedKcal !== null);
      const review = latestKnown?.goal === 'muscleGain' ? { ...latestKnown, day: dayKey(latestKnown.ranAt) } : null;
      return {
        underFloorText: underFloor.raised ? underFloorText(Math.ceil(floor.kcal)) : null,
        rateOfGain: rateOfGainViewModel(rateOfGainStatus(selection, review?.slopePctPerWeek ?? null), review, selection.ratePreset),
        estimateReviewed: previousEstimate.reviewDueDay !== null,
      };
    }),
    expenditure: (): Promise<ExpenditureDetailContent> => withContext((context) => {
      const { estimate, previousEstimate, reviews, plan, underFloor, floor, skippedCount } = context;
      const source = reviews.find((review) => review.dueDay === previousEstimate.reviewDueDay);
      return {
        estimate: estimate.status === 'known' ? { known: true, valueText: `${formatKcal(estimate.rawKcal)} per day` }
          : { known: false, shortfallText: shortfallText(estimate) ?? '' },
        windowText: `${formatDay(estimate.window.from)} – ${formatDay(estimate.window.to)}`,
        excluded: excludedTexts(estimate.excluded),
        figures: estimate.status === 'known' ? figureRows(estimate) : [],
        usedText: previousEstimate.reviewDueDay === null
          ? `${plan.kcalOrigin === 'startingEstimate' ? 'Your target still uses' : 'Your next review with enough data starts from'} your starting estimate of ${formatKcal(previousEstimate.kcal)} per day.`
          : `The latest review${source ? `, on ${formatDay(dayKey(source.ranAt))},` : ''} settled on ${formatKcal(previousEstimate.kcal)} per day. Each review moves halfway toward the newest figure.`,
        targetText: `${formatKcal(plan.kcalTarget)} · ${goalRateText(plan.ratePreset)}`,
        nextReviewText: context.nextReviewDay <= context.today ? 'Next review: the next time you open Motive' : `Next review: from ${formatDay(context.nextReviewDay)}`,
        underFloorText: underFloor.raised ? underFloorText(Math.ceil(floor.kcal)) : null,
        reviews: reviews.map((review) => reviewResultViewModel(review, dayKey(review.ranAt))),
        skippedText: skippedCount ? `${skippedCount} unreadable ${skippedCount === 1 ? 'entry was' : 'entries were'} left out and kept in your record.` : null,
      };
    }),
  };
}
export const nutritionReads = createNutritionReads();
