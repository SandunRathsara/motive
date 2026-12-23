import { z } from 'zod';

import { storedJsonSchema } from '@/lib/contracts/stored-json';
import { excludedDayStatuses, kcalGuardrails, kcalNoChangeReasons, loggedDayMarks, proteinNoChangeReasons } from './nutrition.rules';
import { activityLevelOptions, goalOptions, goalRatePresets, nutritionInputBounds } from './nutrition.types';
import type { GoalSelection, NutritionProfile, StartingPlanInput } from './nutrition.types';

export const nutritionProfileSchema = z.object({
  sex: z.enum(['female', 'male']),
  age: z.number().int().min(nutritionInputBounds.age.min).max(nutritionInputBounds.age.max),
  heightCm: z.number().min(nutritionInputBounds.heightCm.min).max(nutritionInputBounds.heightCm.max),
  activityLevel: z.literal(activityLevelOptions.map((option) => option.value)),
}) satisfies z.ZodType<NutritionProfile>;

export const goalSelectionSchema = z.discriminatedUnion('goal', [
  z.object({ goal: z.literal('fatLoss'), ratePreset: z.literal(goalRatePresets.fatLoss) }),
  z.object({ goal: z.literal('maintenance'), ratePreset: z.null() }),
  z.object({ goal: z.literal('muscleGain'), ratePreset: z.literal(goalRatePresets.muscleGain) }),
]) satisfies z.ZodType<GoalSelection>;

/** Canonical units only; text-to-number conversion belongs at the form boundary. */
export const startingPlanInputSchema = z.intersection(
  nutritionProfileSchema.extend({
    weightKg: z.number().min(nutritionInputBounds.weightKg.min).max(nutritionInputBounds.weightKg.max),
  }),
  goalSelectionSchema,
) satisfies z.ZodType<StartingPlanInput>;

// ── Review records and Evidence Snapshots (NUT-13). Aggregates only, never row ids. ──
const count = z.number().int().nonnegative();
const kcalNumber = z.number().int();
const ratePreset = z.union([z.literal([...goalRatePresets.fatLoss, ...goalRatePresets.muscleGain]), z.null()]);
const goal = z.enum(goalOptions.map((option) => option.value));
export const dayKeySchema = z.iso.date();
const windowSchema = z.object({ from: dayKeySchema, to: dayKeySchema }).strict();
const engineOutcomes = ['proposed', 'held', 'suppressed'] as const;

export const loggedDayMarkSchema = z.object({
  day: dayKeySchema, mark: z.enum(loggedDayMarks), markedAt: z.number().int(),
}).strict();
export type LoggedDayMark = z.infer<typeof loggedDayMarkSchema>;
export const loggedDayMarkRowSchema = z.object({ day: z.string(), mark: z.string(), marked_at: z.number() }).strict()
  .transform((row) => ({ day: row.day, mark: row.mark, markedAt: row.marked_at })).pipe(loggedDayMarkSchema);

export const nutritionReviewDetailSchema = z.object({
  version: z.literal(1),
  window: windowSchema,
  goal, ratePreset,
  loggedDays: count, weighIns: count, firstWeekWeighIns: count, lastWeekWeighIns: count,
  excluded: z.record(z.enum(excludedDayStatuses), count),
  meanIntakeKcal: z.number().nullable(), slopeKgPerWeek: z.number().nullable(), slopePctPerWeek: z.number().nullable(),
  floorKcal: kcalNumber, underFloorMeanKcal: z.number().nullable(),
  kcal: z.object({
    outcome: z.enum([...kcalNoChangeReasons, ...engineOutcomes]), number: z.number().int().positive().nullable(),
    before: kcalNumber, after: kcalNumber.nullable(),
    guardrail: z.enum(kcalGuardrails).nullable(), rateUnreachable: z.boolean(), suggestedSlowerPreset: ratePreset,
  }).strict(),
  protein: z.object({
    outcome: z.enum([...proteinNoChangeReasons, ...engineOutcomes]), number: z.number().int().positive().nullable(),
    before: count, after: count.nullable(),
  }).strict(),
}).strict();
export const nutritionReviewSchema = nutritionReviewDetailSchema.extend({
  dueDay: dayKeySchema, ranAt: z.number().int(),
  rawKcal: z.number().nullable(), smoothedKcal: z.number().nullable(), underFloorRaised: z.boolean(),
}).strict().refine((review) => {
  // A known estimate carries every figure it was computed from; an insufficient one carries none (NUT-6).
  const figures = [review.rawKcal, review.smoothedKcal, review.meanIntakeKcal, review.slopeKgPerWeek, review.slopePctPerWeek];
  const known = figures.filter((figure) => figure !== null).length;
  return known === (review.kcal.outcome === 'insufficientEvidence' ? 0 : figures.length);
}, { message: 'Estimate figures must match the outcome' });
export type NutritionReview = z.infer<typeof nutritionReviewSchema>;
export const nutritionReviewRowSchema = z.object({
  due_day: z.string(), ran_at: z.number(), raw_kcal: z.number().nullable(), smoothed_kcal: z.number().nullable(),
  under_floor_raised: z.union([z.literal(0), z.literal(1)]), detail_json: storedJsonSchema.pipe(nutritionReviewDetailSchema),
}).strict().transform((row) => ({
  ...row.detail_json, dueDay: row.due_day, ranAt: row.ran_at, rawKcal: row.raw_kcal, smoothedKcal: row.smoothed_kcal,
  underFloorRaised: row.under_floor_raised === 1,
})).pipe(nutritionReviewSchema);
export const latestDueDayRowSchema = z.object({ due_day: dayKeySchema.nullable() }).strict().transform((row) => row.due_day);

/** The latest smoothed Expenditure Estimate and the review it came from. */
export const nutritionEstimateSchema = z.object({ smoothedKcal: z.number(), reviewDueDay: dayKeySchema, updatedAt: z.number().int() }).strict();
export type NutritionEstimate = z.infer<typeof nutritionEstimateSchema>;
export const nutritionEstimateRowSchema = z.object({
  id: z.literal(1), smoothed_kcal: z.number(), review_due_day: z.string(), updated_at: z.number(),
}).strict().transform((row) => ({ smoothedKcal: row.smoothed_kcal, reviewDueDay: row.review_due_day, updatedAt: row.updated_at })).pipe(nutritionEstimateSchema);

export const kcalSnapshotSchema = z.object({
  version: z.literal(1),
  window: windowSchema, totalDays: count, loggedDays: count, weighIns: count,
  meanIntakeKcal: z.number(), slopeKgPerWeek: z.number(), slopePctPerWeek: z.number(),
  rawEstimateKcal: z.number(), smoothedEstimateKcal: z.number(),
  previousTargetKcal: kcalNumber, proposedTargetKcal: kcalNumber,
  goal, ratePreset, floorKcal: kcalNumber,
  floorApplied: z.boolean(), capApplied: z.boolean(), exceedsCap: z.boolean(),
  guardrail: z.enum(kcalGuardrails).nullable(), rateUnreachable: z.boolean(), suggestedSlowerPreset: ratePreset,
}).strict();
export type KcalSnapshot = z.infer<typeof kcalSnapshotSchema>;

export const proteinSnapshotSchema = z.object({
  version: z.literal(1),
  trendWeightThenKg: z.number().positive(), trendWeightNowKg: z.number().positive(), changeKg: z.number(),
  factorGPerKg: z.number().positive(), goal, previousFloorG: count, proposedFloorG: count, weighInsLast7Days: count,
}).strict();
export type ProteinSnapshot = z.infer<typeof proteinSnapshotSchema>;
