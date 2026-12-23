import { notifyPlanChangesCommitted, submitReviewIn } from '@/features/plan';
import type { OpenReview } from '@/features/reviews';
import { evaluateDataSign } from '@/features/safety';
import type { PlanChangeEvaluation, PlanChangeReviewOutcome } from '@/lib/contracts/plan-change';
import { requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { nutritionKeys } from '../hooks/query-keys';
import { NutritionReviewError } from '../nutrition.errors';
import { dampEstimate, sustainedUnderFloor } from '../nutrition.rules';
import type { NutritionReview } from '../nutrition.schemas';
import { readNutritionContext, type NutritionContext } from './nutrition-context';
import { createNutritionRepository } from './nutrition-repository';
import { decideKcal, decideProtein, kcalEvaluation, proteinEvaluation } from './plan-change-kinds';

type EngineOutcome = { outcome: 'proposed' | 'held' | 'suppressed'; number: number | null };

/** Null when the rule itself did not fire. Anything else the engine could answer is a defect, and rolls the review back. */
function engineOutcome(kind: 'kcal' | 'protein', evaluation: PlanChangeEvaluation, outcomes: readonly PlanChangeReviewOutcome[]): EngineOutcome | null {
  const result = outcomes.find((outcome) => outcome.kind === kind);
  if (!result || (result.outcome === 'noFire') !== (evaluation.status === 'noFire')) throw new NutritionReviewError('engineMismatch');
  return result.outcome === 'noFire' ? null : { outcome: result.outcome, number: result.number };
}

/** One review: record, new smoothed estimate and submitted candidates, all in the caller's transaction (NUT-7). */
async function reviewIn(tx: SqlConnection, context: NutritionContext, now: number): Promise<NutritionReview> {
  const { estimate, plan, selection, underFloor } = context;
  const known = estimate.status === 'known' ? { ...estimate, smoothedKcal: dampEstimate(context.previousEstimate.kcal, estimate.rawKcal) } : null;
  const kcal = known && decideKcal(context, known);
  const kcalResult: PlanChangeEvaluation = known && kcal ? kcalEvaluation(context, known, kcal) : { status: 'noFire', reason: 'insufficientEvidence' };
  const protein = decideProtein(context);
  const proteinResult = proteinEvaluation(context, protein);
  const outcomes = await submitReviewIn(tx, [{ kind: 'kcal', evaluation: kcalResult }, { kind: 'protein', evaluation: proteinResult }], now);

  const review: NutritionReview = {
    version: 1, dueDay: context.nextReviewDay, ranAt: now, window: estimate.window, goal: selection.goal, ratePreset: selection.ratePreset,
    loggedDays: estimate.loggedDays, weighIns: estimate.weighIns, firstWeekWeighIns: estimate.firstWeekWeighIns, lastWeekWeighIns: estimate.lastWeekWeighIns,
    excluded: estimate.excluded,
    rawKcal: known?.rawKcal ?? null, smoothedKcal: known?.smoothedKcal ?? null, meanIntakeKcal: known?.meanIntakeKcal ?? null,
    slopeKgPerWeek: known?.slopeKgPerWeek ?? null, slopePctPerWeek: known?.slopePctPerWeek ?? null,
    floorKcal: Math.ceil(context.floor.kcal), underFloorRaised: underFloor.raised, underFloorMeanKcal: underFloor.meanIntakeKcal,
    kcal: {
      ...(engineOutcome('kcal', kcalResult, outcomes) ?? { outcome: kcal?.status === 'noChange' ? kcal.reason : 'insufficientEvidence' as const, number: null }),
      before: plan.kcalTarget, after: kcal?.status === 'proposal' ? kcal.after : null,
      guardrail: kcal?.guardrail ?? null, rateUnreachable: kcal?.rateUnreachable ?? false, suggestedSlowerPreset: kcal?.suggestedSlowerPreset ?? null,
    },
    protein: {
      ...(engineOutcome('protein', proteinResult, outcomes) ?? { outcome: protein.status === 'noChange' ? protein.reason : 'sameFloor' as const, number: null }),
      before: plan.proteinFloorG, after: protein.status === 'proposal' ? protein.after : null,
    },
  };
  const repository = createNutritionRepository(tx);
  await repository.insertReview(review);
  if (known) await repository.saveEstimate({ smoothedKcal: known.smoothedKcal, reviewDueDay: review.dueDay, updatedAt: now });
  return review;
}

export function createNutritionReview(connection?: SqlExecutor) {
  let inFlight: Promise<void> | null = null;

  async function run(now: number): Promise<void> {
    if (!recordWritesAllowed()) return;
    const result = await (connection ?? requireRecord()).transaction(async (tx) => {
      const context = await readNutritionContext(tx, now);
      if (!context) return null;
      const review = context.nextReviewDay <= context.today ? await reviewIn(tx, context, now) : null;
      const unreadableDueDays = await createNutritionRepository(tx).listUnreadableDueDays(context.today);
      return {
        reviewed: review !== null, floorKcal: Math.ceil(context.floor.kcal),
        sustained: sustainedUnderFloor(review ? [review, ...context.reviews] : context.reviews, unreadableDueDays, context.today),
      };
    });
    if (result?.reviewed) notifyPlanChangesCommitted();
    // Every open, reviewed or not: figures derived from synced weights or a new day are stale by now.
    void queryClient.invalidateQueries({ queryKey: nutritionKeys.all });
    // Safety writes through its own connection, so it can only follow the commit. The condition is rebuilt from the
    // stored reviews on every open, so an app killed in between raises or clears the sign on the next one (SAFE-5).
    if (result && result.sustained !== null) {
      await evaluateDataSign('sustainedUnderFloor', result.sustained ? { raised: true, parameters: { floorKcal: result.floorKcal } } : { raised: false });
    }
  }

  return {
    key: 'nutrition' as const,
    /** Overlapping opens share one run; the due check and the unique due day make a repeat harmless. */
    runIfDue(now: number): Promise<void> {
      inFlight ??= run(now).finally(() => { inFlight = null; });
      return inFlight;
    },
    /** Resolves once a running review, including its safety follow-up, has finished or failed. */
    async settled() { await inFlight?.catch(() => undefined); },
    isIdle: () => inFlight === null,
  };
}
export const nutritionReview = createNutritionReview();
/** Slice 6's orchestrator runs this after the open-time Health refresh. It must run before the training review, so kcal beats Deload (PLAN-5). */
export const nutritionOpenReview: OpenReview = { key: 'nutrition', runIfDue: (now) => nutritionReview.runIfDue(now) };
