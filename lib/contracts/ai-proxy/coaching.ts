import { z } from 'zod';
import { textWarningSignSchema } from '../warning-signs';

/** Request-local evidence id. The device maps it back; it never derives from a stored id (AI-1). */
export const evidenceRefSchema = z.string().regex(/^e[1-9]\d{0,3}$/);
const day = z.iso.date();
/** `null` = unknown, stated explicitly; never 0 or omitted. */
const known = z.number().nullable();
const coverage = z.object({ known: z.number().int().nonnegative(), of: z.number().int().nonnegative() }).strict();

export const coachingDaySchema = z.object({
  ref: evidenceRefSchema, day,
  weightKg: known, trendWeightKg: known, sleepMin: known,
  hrvMs: known, hrvBaselineMs: known, restingHrBpm: known, restingHrBaselineBpm: known,
  kcal: known, proteinG: known, carbsG: known, fatG: known,
  /** Items whose nutrients are unknown that day: kcal/protein are then lower bounds. */
  unknownFoodItems: z.number().int().nonnegative(),
  /** NUT-5: whether the day counts as a Logged Day; null while pending or unknown. */
  loggedDay: z.boolean().nullable(),
  /** null while a completed session of that day can't be read: the count is unknown, never smaller. */
  completedSessions: z.number().int().nonnegative().nullable(),
}).strict();
export const coachingFoodItemSchema = z.object({
  ref: evidenceRefSchema, day, mealSlot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  name: z.string().min(1), portion: z.string().min(1), kcal: known, proteinG: known, carbsG: known, fatG: known,
}).strict();
export const coachingExerciseSchema = z.object({
  ref: evidenceRefSchema, day, session: z.string().min(1), deload: z.boolean(), exercise: z.string().min(1),
  sets: z.array(z.object({ type: z.enum(['working', 'warmup']), loadKg: known, reps: z.number().int().positive() }).strict()),
}).strict();
export const coachingPlanChangeSchema = z.object({
  ref: evidenceRefSchema, number: z.number().int().positive(), kind: z.enum(['kcal', 'deload', 'frequency', 'protein']),
  state: z.enum(['proposed', 'applied', 'declined', 'superseded', 'reverted']),
  title: z.string(), before: z.string(), after: z.string(), why: z.string(), effect: z.string(), horizon: z.string(), howToReverse: z.string(),
  evidence: z.array(z.object({ label: z.string(), value: z.string(), notUsedInDecision: z.boolean() }).strict()),
}).strict();

export const coachingContextSchema = z.object({
  asOf: day,
  units: z.object({ weight: z.literal('kg'), sleep: z.literal('min'), hrv: z.literal('ms'), restingHeartRate: z.literal('bpm'), energy: z.literal('kcal'), macros: z.literal('g') }).strict(),
  /** Oldest first, at most 28. */
  days: z.array(coachingDaySchema).max(28),
  coverage: z.object({ weight: coverage, sleep: coverage, hrv: coverage, restingHeartRate: coverage, loggedDays: coverage }).strict(),
  plan: z.object({
    ref: evidenceRefSchema, goal: z.enum(['fatLoss', 'maintenance', 'muscleGain']), ratePresetPctPerWeek: known,
    kcalTarget: z.number(), proteinFloorG: z.number(), weeklySessionTarget: z.number().int(), ageYears: z.number().int().nullable(),
    /** null while a completed session of this training week can't be read. */
    sessionsThisWeek: z.number().int().nonnegative().nullable(),
  }).strict(),
  nutrition: z.object({
    ref: evidenceRefSchema, expenditureKcal: known,
    /** Stated shortfall while the estimate is insufficient, for example "11 of 14 Logged Days". */
    insufficient: z.string().nullable(), adherence: z.string().nullable(), lastReview: z.string().nullable(),
  }).strict().nullable(),
  /** Last 7 days, or cited evidence only. */
  food: z.array(coachingFoodItemSchema),
  training: z.array(coachingExerciseSchema),
  planChange: coachingPlanChangeSchema.nullable(),
  /** Stored training left out because it can't be read: completed sessions of the 28 days, and sets of the 7 days whose sets are sent. */
  unreadable: z.object({ sessions: z.number().int().nonnegative(), sets: z.number().int().nonnegative() }).strict(),
}).strict();
export type CoachingContext = z.infer<typeof coachingContextSchema>;

export const coachingTurnSchema = z.object({ role: z.enum(['owner', 'coach']), text: z.string().min(1).max(4_000) }).strict();
export type CoachingTurn = z.infer<typeof coachingTurnSchema>;
export const coachingRequestSchema = z.object({
  question: z.string().trim().min(1).max(4_000),
  /** Earlier turns of this thread, oldest first; one message is one turn (slice 11 D1). */
  turns: z.array(coachingTurnSchema).max(6),
  context: coachingContextSchema,
}).strict();
export type CoachingRequest = z.infer<typeof coachingRequestSchema>;

/** The model's fixed output schema. Health facts and refs never appear in the schema definition itself. */
export const coachingResponseSchema = z.object({
  answer: z.string(),
  evidenceRefs: z.array(evidenceRefSchema),
  insufficientData: z.boolean(),
  escalation: textWarningSignSchema.nullable(),
}).strict();
export type CoachingResponse = z.infer<typeof coachingResponseSchema>;

/** The app-side contract. `body` is the exact serialized request, so What the coach can see shows what was sent. */
export interface CoachingService {
  ask(body: string, options?: { signal?: AbortSignal }): Promise<CoachingResponse>;
}
