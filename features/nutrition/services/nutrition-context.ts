import { getDayIntakes } from '@/features/food';
import { getWeightEvidenceIn } from '@/features/health';
import { createPlanRepository, createPlanStore, type PlanState, type PlanVersion } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import type { DayIntake, DayRange } from '@/lib/contracts/day-intake';
import type { SqlConnection, SqlExecutor } from '@/lib/persistence';
import { dayKey } from '@/lib/utils/time';
import { NutritionReviewError } from '../nutrition.errors';
import {
  classifyDay, expenditureEstimate, nextReviewDay, reviewRules, reviewWindow, shiftDay, underFloor,
  type ClassifiedDay, type ExpenditureEstimate, type LoggedDayMarkValue, type UnderFloor,
} from '../nutrition.rules';
import { goalSelectionSchema, type NutritionReview } from '../nutrition.schemas';
import type { CalorieFloor, GoalSelection } from '../nutrition.types';
import { calculateCalorieFloor } from '../nutrition.utils';
import { createNutritionRepository } from './nutrition-repository';

export interface NutritionDay extends ClassifiedDay { intake: DayIntake; mark: LoggedDayMarkValue | null; targetKcal: number; proteinFloorG: number }
export interface NutritionContext {
  today: string;
  /** Newest first. */
  versions: PlanVersion[];
  plan: PlanState;
  selection: GoalSelection;
  /** Current Trend Weight only; null when unknown. */
  trendWeightKg: number | null;
  weighInsLast7Days: number;
  /** Trend Weight, else the latest known one, else the Profile weight (NUT-1, NUT-8). */
  referenceWeightKg: number;
  floor: CalorieFloor;
  estimate: ExpenditureEstimate;
  underFloor: UnderFloor;
  /** What the next review damps from: the last smoothed estimate, or the starting estimate before the first one. */
  previousEstimate: { kcal: number; reviewDueDay: string | null };
  /** Newest first. */
  reviews: NutritionReview[];
  /** Unreadable marks and reviews: left out, never silently (DATA-6). */
  skippedCount: number;
  /** Due when not after `today`. */
  nextReviewDay: string;
  readDays(range: DayRange): Promise<NutritionDay[]>;
}

/** PLAN-7: the targets in effect at the end of the day, so today follows the newest version at once. */
function planForDay(versions: readonly PlanVersion[], day: string): PlanState {
  return (versions.find((version) => dayKey(version.createdAt) <= day) ?? versions[versions.length - 1]).snapshot;
}

/**
 * Every input of the nutrition rules, read through one transaction connection so a review, a re-evaluation and
 * the screens all see one consistent record. Null before onboarding.
 */
export async function readNutritionContext(tx: SqlConnection, now: number): Promise<NutritionContext | null> {
  const today = dayKey(now);
  const plans = createPlanRepository(tx);
  const { rows: versions, skippedCount: skippedVersions } = await plans.listVersions();
  if (skippedVersions) throw new NutritionReviewError('invalidRecord', skippedVersions);
  if (!versions.length) return null;
  const { profile } = await createProfileRepository(tx, () => now).read();
  const starting = await plans.readStartingEstimate();
  // `nutritionTargetStart` only reads, so a transaction connection is enough for this store.
  const targetStart = await createPlanStore({ connection: tx as SqlExecutor }).nutritionTargetStart();
  if (!profile || !starting.estimate || targetStart.createdAt === null) throw new NutritionReviewError('invalidRecord');

  const repository = createNutritionRepository(tx);
  const reviews = await repository.listReviews();
  const { estimate: saved, skippedCount: skippedEstimates } = await repository.readEstimate();
  // Damping from the starting estimate again would silently undo earlier reviews.
  if (skippedEstimates) throw new NutritionReviewError('invalidRecord', skippedEstimates);
  const latestDueDay = await repository.readLatestDueDay();
  const latestRanDay = reviews.rows[0] ? dayKey(reviews.rows[0].ranAt) : null;
  const savedMarks = await repository.listMarkValues();
  const marks = new Map(savedMarks.rows.map((row) => [row.day, row.mark]));
  const window = reviewWindow(today);
  const weights = await getWeightEvidenceIn(tx, { startDay: window.from, endDay: today }, { now });

  const plan = versions[0].snapshot;
  const selection = goalSelectionSchema.parse({ goal: plan.goal, ratePreset: plan.ratePreset });
  const trendWeightKg = weights.trendWeight.known ? weights.trendWeight.value : null;
  const referenceWeightKg = trendWeightKg ?? (weights.latestKnownTrendWeight.known ? weights.latestKnownTrendWeight.value : profile.weightKg);
  const floor = calculateCalorieFloor(profile, referenceWeightKg);
  const readDays = async (range: DayRange) => (await getDayIntakes(range, tx)).map((intake): NutritionDay => {
    const mark = marks.get(intake.day) ?? null;
    const { kcalTarget: targetKcal, proteinFloorG } = planForDay(versions, intake.day);
    return { day: intake.day, ...classifyDay(intake, mark, targetKcal), kcal: intake.totals.kcal.known, intake, mark, targetKcal, proteinFloorG };
  });

  const days = await readDays(window);
  const startedDay = dayKey(versions[versions.length - 1].createdAt);
  // The last 7 Logged Days can reach past the review window when logging is sparse.
  const sparse = days.filter((day) => day.status === 'logged').length < reviewRules.underFloorDays;
  const earlier = sparse && startedDay < window.from ? await readDays({ from: startedDay, to: shiftDay(window.from, -1) }) : [];

  return {
    today, versions, plan, selection, trendWeightKg, weighInsLast7Days: weights.trendWeight.coverage.known, referenceWeightKg, floor,
    estimate: expenditureEstimate({
      window, days, referenceWeightKg,
      weighIns: weights.days.flatMap((weight) => weight.known ? [{ day: weight.day, kg: weight.value }] : []),
    }),
    underFloor: underFloor([...earlier, ...days], floor),
    previousEstimate: saved ? { kcal: saved.smoothedKcal, reviewDueDay: saved.reviewDueDay } : { kcal: starting.estimate.valueKcal, reviewDueDay: null },
    reviews: reviews.rows, skippedCount: reviews.skippedCount + savedMarks.skippedCount,
    nextReviewDay: nextReviewDay({
      today, startedDay, targetStartDay: dayKey(targetStart.createdAt),
      // A device that moved west since the review can put its run on the day before its due day.
      lastReviewDay: latestDueDay !== null && (latestRanDay === null || latestDueDay > latestRanDay) ? latestDueDay : latestRanDay,
    }),
    readDays,
  };
}
