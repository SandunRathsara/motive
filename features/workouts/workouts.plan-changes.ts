import { z } from 'zod';
import { planChangeKinds, type PlanChangeExplanation, type PlanChangeRecord, type PlanChangeReviewOutcome } from '@/lib/contracts/plan-change';
import { storedJsonSchema } from '@/lib/contracts/stored-json';
import { formatDate, formatNumber, plural } from './workouts.format';

/** Evidence Snapshots and deterministic explanations of the two training kinds (TRN-10, PLAN-2). Pure. */
const count = z.number().int().nonnegative();
/** Absent when everything could be read, as in every snapshot stored before it existed. */
const unreadable = z.number().int().positive().optional();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const frequencySnapshotSchema = z.object({
  version: z.literal(1),
  weeks: z.array(z.object({ weekStartDay: day, completed: count, unreadable, target: z.number().int().min(1).max(6) }).strict()).length(3),
  /** Full closed weeks the Training Program had existed for. */
  programWeeks: count,
  programStartedAt: z.number().int(),
  proposedTarget: z.number().int().min(1).max(6),
}).strict();
export type FrequencySnapshot = z.infer<typeof frequencySnapshotSchema>;

const coverage = z.object({ known: count, of: count, unit: z.enum(['days', 'nights']) }).strict();
const contextValue = z.discriminatedUnion('known', [
  z.object({ known: z.literal(true), value: z.number(), coverage }).strict(),
  z.object({ known: z.literal(false), reason: z.string(), coverage }).strict(),
]);
const comparison = z.object({ last7: contextValue, baseline: contextValue }).strict();
/** Units are fixed by the snapshot version: sleep in minutes, HRV in ms, resting heart rate in bpm. */
const healthContext = z.object({
  label: z.literal('not used in the decision'), asOf: z.number().int(),
  sleep: comparison, hrv: comparison, restingHeartRate: comparison,
}).strict();
export type DeloadHealthContext = z.infer<typeof healthContext>;

export const deloadSnapshotSchema = z.object({
  version: z.literal(1),
  eligibleCount: count, stalledCount: count, sessions: z.number().int().min(1).max(6),
  exercises: z.array(z.object({ name: z.string().min(1), kind: z.enum(['failed-sets', 'no-rep-gain']), at: z.number().int() }).strict()).min(1),
  /** Workouts left out of the stall history. */
  unreadable,
  /** Context only (TRN-11); null when Health data couldn't be read. */
  health: healthContext.nullable(),
}).strict();
export type DeloadSnapshot = z.infer<typeof deloadSnapshotSchema>;

const reviewOutcomeSchema: z.ZodType<PlanChangeReviewOutcome> = z.discriminatedUnion('outcome', [
  z.object({ kind: z.enum(planChangeKinds), outcome: z.enum(['proposed', 'held', 'suppressed']), number: z.number().int().positive().nullable() }).strict(),
  z.object({ kind: z.enum(planChangeKinds), outcome: z.literal('noFire'), reason: z.string() }).strict(),
]);
export const trainingReviewRowSchema = z.object({ week_start_day: day, ran_at: z.number().int(), outcomes_json: storedJsonSchema.pipe(z.array(reviewOutcomeSchema)) }).strict()
  .transform((row) => ({ weekStartDay: row.week_start_day, ranAt: row.ran_at, outcomes: row.outcomes_json }));
export const deloadCompletionRowSchema = z.object({ change_number: z.number().int().positive(), sessions: z.number().int().min(1).max(6), completed_at: z.number().int() }).strict()
  .transform((row) => ({ changeNumber: row.change_number, sessions: row.sessions, completedAt: row.completed_at }));

const perWeek = (target: number) => `${plural(target, 'session')} a week`;
/** A calendar day from its key, at noon so no zone or clock change can shift it. */
const weekLabel = (startDay: string) => `Week of ${formatDate(Date.parse(`${startDay}T12:00:00Z`), () => 0)}`;

export function explainFrequency(change: PlanChangeRecord<FrequencySnapshot>): PlanChangeExplanation {
  const { snapshot } = change;
  const before = change.before ?? 0;
  const after = change.after ?? 0;
  const down = change.direction === 'down';
  const unread = snapshot.weeks.reduce((sum, week) => sum + (week.unreadable ?? 0), 0);
  return {
    title: `Weekly target ${before} → ${plural(after, 'session')}`,
    beforeText: perWeek(before), afterText: perWeek(after),
    why: `You finished ${down ? 'fewer' : 'more'} sessions than your target in each of the last 3 weeks.${
      unread ? ` ${plural(unread, 'workout')} from those weeks couldn’t be read. Counting ${unread === 1 ? 'it' : 'them'} wouldn’t change this.` : ''}`,
    evidence: [
      ...snapshot.weeks.map((week) => ({ label: weekLabel(week.weekStartDay), value: `${week.completed} done, ${week.unreadable ? `${week.unreadable} unreadable, ` : ''}target ${week.target}` })),
      { label: 'Your Training Program', value: `${plural(snapshot.programWeeks, 'full week')} old` },
    ],
    effect: `Your weekly target ${down ? 'fits how often you train' : 'catches up with how often you train'}. Your templates and their order stay the same.`,
    horizon: 'It shows on Train right away and is judged from the next closed week.',
    howToReverse: 'Revert it from the Plan screen within 7 days, or set your weekly target in Settings at any time.',
  };
}

const stallText = { 'failed-sets': '2 sessions in a row below the rep range', 'no-rep-gain': '3 sessions in a row with no rep gain' } as const;

function contextRows(health: DeloadHealthContext | null) {
  if (!health) return [];
  type Value = DeloadHealthContext['sleep']['last7'];
  const minutes = (value: number) => `${Math.floor(Math.round(value) / 60)} h ${Math.round(value) % 60} min`;
  const text = (value: Value, format: (amount: number) => string) =>
    `${value.known ? format(value.value) : 'unknown'} (${value.coverage.known} of ${value.coverage.of} ${value.coverage.unit})`;
  const row = (label: string, { last7, baseline }: DeloadHealthContext['sleep'], format: (amount: number) => string) =>
    ({ label, value: `Last 7 days ${text(last7, format)}. Baseline ${text(baseline, format)}.`, context: true });
  return [
    row('Sleep', health.sleep, minutes),
    row('HRV', health.hrv, (value) => `${formatNumber(Math.round(value))} ms`),
    row('Resting heart rate', health.restingHeartRate, (value) => `${formatNumber(Math.round(value))} bpm`),
  ];
}

export function explainDeload(change: PlanChangeRecord<DeloadSnapshot>): PlanChangeExplanation {
  const { snapshot } = change;
  const sessions = plural(snapshot.sessions, 'session');
  const unread = snapshot.unreadable ?? 0;
  const next = snapshot.sessions === 1 ? 'session' : sessions;
  return {
    title: `Deload for your next ${next}`,
    beforeText: 'All working sets', afterText: `Half the working sets, for ${sessions}`,
    why: `${snapshot.stalledCount} of ${plural(snapshot.eligibleCount, 'exercise')} with enough history stalled in the last 14 days.${
      unread ? ` ${plural(unread, 'workout')} couldn’t be read in full, so ${unread === 1 ? 'it was' : 'they were'} left out.` : ''}`,
    evidence: [
      ...snapshot.exercises.map((exercise) => ({ label: exercise.name, value: `${stallText[exercise.kind]}, ${formatDate(exercise.at)}` })),
      ...contextRows(snapshot.health),
    ],
    effect: 'You keep the same loads and do half the working sets, rounded up. Progression pauses, then carries on from the loads you have now.',
    horizon: `It covers the next ${next} you start. A session in progress doesn’t change.`,
    howToReverse: 'Revert it from the Plan screen within 7 days to end it early. Deload sessions you already did stay out of your progression.',
  };
}
