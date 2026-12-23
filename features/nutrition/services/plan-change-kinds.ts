import { getWeightEvidenceIn } from '@/features/health';
import { withdrawPendingIn } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import type { PlanChangeEvaluation, PlanChangeKindDefinition } from '@/lib/contracts/plan-change';
import type { SqlConnection } from '@/lib/persistence';
import { dayKey } from '@/lib/utils/time';
import { NutritionReviewError } from '../nutrition.errors';
import { explainKcalChange, explainProteinChange } from '../nutrition.explanations';
import { evaluateKcalReview, evaluateProteinFloor, reviewRules, type KcalDecision, type ProteinDecision } from '../nutrition.rules';
import { kcalSnapshotSchema, proteinSnapshotSchema, type KcalSnapshot, type NutritionReview, type ProteinSnapshot } from '../nutrition.schemas';
import { calculateCalorieFloor } from '../nutrition.utils';
import { readNutritionContext, type NutritionContext } from './nutrition-context';

type KnownReview = Pick<NutritionReview, 'window' | 'loggedDays' | 'weighIns'> & {
  meanIntakeKcal: number; slopeKgPerWeek: number; slopePctPerWeek: number; rawKcal: number; smoothedKcal: number;
};
const noFire = (reason: string) => ({ status: 'noFire' as const, reason });

/** NUT-7 against the plan, floor and Under-Floor state of `context`, and the estimate of one review. */
export function decideKcal(context: NutritionContext, review: KnownReview): KcalDecision {
  return evaluateKcalReview({
    smoothedKcal: review.smoothedKcal, slopePctPerWeek: review.slopePctPerWeek, selection: context.selection,
    referenceWeightKg: context.referenceWeightKg, currentTargetKcal: context.plan.kcalTarget, floor: context.floor,
    underFloorRaised: context.underFloor.raised,
  });
}

export function kcalEvaluation(context: NutritionContext, review: KnownReview, decision: KcalDecision): PlanChangeEvaluation<KcalSnapshot> {
  if (decision.status === 'noChange') return noFire(decision.reason);
  const { before, after, direction, floorKcal, floorApplied, capApplied, exceedsCap, guardrail, rateUnreachable, suggestedSlowerPreset } = decision;
  return { status: 'candidate', candidate: { direction, before, after, snapshot: {
    version: 1, window: review.window, totalDays: reviewRules.windowDays, loggedDays: review.loggedDays, weighIns: review.weighIns,
    meanIntakeKcal: review.meanIntakeKcal, slopeKgPerWeek: review.slopeKgPerWeek, slopePctPerWeek: review.slopePctPerWeek,
    rawEstimateKcal: review.rawKcal, smoothedEstimateKcal: review.smoothedKcal,
    previousTargetKcal: before, proposedTargetKcal: after, goal: context.selection.goal, ratePreset: context.selection.ratePreset,
    floorKcal, floorApplied, capApplied, exceedsCap, guardrail, rateUnreachable, suggestedSlowerPreset,
  } } };
}

export const decideProtein = (context: NutritionContext): ProteinDecision => evaluateProteinFloor({
  trendWeightKg: context.trendWeightKg, basisWeightKg: context.plan.proteinBasisWeightKg,
  currentFloorG: context.plan.proteinFloorG, goal: context.plan.goal,
});

export function proteinEvaluation(context: NutritionContext, decision: ProteinDecision): PlanChangeEvaluation<ProteinSnapshot> {
  if (decision.status === 'noChange') return noFire(decision.reason);
  const { before, after, direction } = decision;
  return { status: 'candidate', candidate: { direction, before, after, snapshot: {
    version: 1, trendWeightThenKg: context.plan.proteinBasisWeightKg, trendWeightNowKg: decision.trendWeightKg, changeKg: decision.changeKg,
    factorGPerKg: decision.factorGPerKg, goal: context.plan.goal, previousFloorG: before, proposedFloorG: after,
    weighInsLast7Days: context.weighInsLast7Days,
  } } };
}

/** An unreadable plan or profile means "nothing to propose" here, so it can't fail the user's Apply or Not now. */
async function evaluateWith<Snapshot>(
  read: () => Promise<NutritionContext | null>, evaluate: (context: NutritionContext) => PlanChangeEvaluation<Snapshot>,
): Promise<PlanChangeEvaluation<Snapshot>> {
  try {
    const context = await read();
    return context ? evaluate(context) : noFire('noReview');
  } catch (error) {
    if (error instanceof NutritionReviewError) return noFire('recordUnavailable');
    throw error;
  }
}

/** The floor as whole kcal, from the current profile and latest Trend Weight (NUT-8). */
async function floorKcalIn(tx: SqlConnection, now: number): Promise<number> {
  const { profile } = await createProfileRepository(tx, () => now).read();
  if (!profile) throw new NutritionReviewError('invalidRecord');
  const today = dayKey(now);
  const { latestKnownTrendWeight: weight } = await getWeightEvidenceIn(tx, { startDay: today, endDay: today }, { now });
  return Math.ceil(calculateCalorieFloor(profile, weight.known ? weight.value : profile.weightKg).kcal);
}

export const kcalKind: PlanChangeKindDefinition<KcalSnapshot> = {
  id: 'kcal', snapshotSchema: kcalSnapshotSchema,
  fields: ['kcalTarget'], supersededByFields: ['kcalTarget', 'goal', 'ratePreset'],
  /** A held candidate is recomputed from the latest review's estimate: no new damping step, no new review (NUT-7). */
  evaluate: (tx, now) => evaluateWith(() => readNutritionContext(tx, now), (context) => {
    const review = context.reviews[0];
    if (!review) return noFire('noReview');
    const { meanIntakeKcal, slopeKgPerWeek, slopePctPerWeek, rawKcal, smoothedKcal } = review;
    if (meanIntakeKcal === null || slopeKgPerWeek === null || slopePctPerWeek === null || rawKcal === null || smoothedKcal === null) return noFire('insufficientEvidence');
    // A later Goal or kcal change restarted the review clock and withdrew this review's candidate (PLAN-3, NUT-12).
    const changed = context.versions.some((version) => version.createdAt > review.ranAt &&
      (['goal', 'ratePreset', 'kcalTarget'] as const).some((field) => version.diff[field] !== undefined));
    if (changed) return noFire('targetChanged');
    const known = { ...review, meanIntakeKcal, slopeKgPerWeek, slopePctPerWeek, rawKcal, smoothedKcal };
    return kcalEvaluation(context, known, decideKcal(context, known));
  }),
  /** The floor and the Under-Floor Signal can move while a proposal waits (NUT-8, NUT-10). */
  async canApply(tx, change, now) {
    const context = await readNutritionContext(tx, now);
    if (!context || change.after === null || change.after < context.floor.kcal) return false;
    return !(change.direction === 'down' && context.underFloor.raised);
  },
  /** Undoing an increase has nowhere to go once the floor has reached it. An unreadable profile hides Revert, not the screen. */
  async canRevert(tx, change, now) {
    if (change.direction !== 'up' || change.after === null) return true;
    try { return await floorKcalIn(tx, now) < change.after; }
    catch (error) {
      if (error instanceof NutritionReviewError) return false;
      throw error;
    }
  },
  revertTo: async (tx, value, now) => Math.max(value, await floorKcalIn(tx, now)),
  explain: explainKcalChange,
};

export const proteinKind: PlanChangeKindDefinition<ProteinSnapshot> = {
  id: 'protein', snapshotSchema: proteinSnapshotSchema,
  fields: ['proteinFloorG'], supersededByFields: ['proteinFloorG', 'goal'],
  // The next 3 kg is measured from the Trend Weight this floor was computed at (NUT-11).
  alsoSets: (change) => ({ proteinBasisWeightKg: change.snapshot.trendWeightNowKg }),
  evaluate: (tx, now) => evaluateWith(() => readNutritionContext(tx, now), (context) => proteinEvaluation(context, decideProtein(context))),
  explain: explainProteinChange,
};

/** ONB-5, NUT-8: a Profile edit can raise the floor above a pending kcal proposal, which must then not be applied. Runs in the edit's transaction. */
export async function withdrawKcalBelowFloorIn(tx: SqlConnection, now: number): Promise<void> {
  const floorKcal = await floorKcalIn(tx, now);
  await withdrawPendingIn(tx, 'kcal', ({ after }) => after !== null && after < floorKcal, now);
}

/** `never` is the element type `registerPlanChangeKinds` takes for a mixed list of kinds. */
export const nutritionPlanChangeKinds: readonly PlanChangeKindDefinition<never>[] = [
  kcalKind as PlanChangeKindDefinition<never>, proteinKind as PlanChangeKindDefinition<never>,
];
