import { z } from 'zod';
import { storedJsonSchema } from '@/lib/contracts/stored-json';
import { textWarningSignSchema } from '@/lib/contracts/warning-signs';

/** Longest question the composer takes; the request contract's own limit. */
export const maxQuestionLength = 4_000;

export const citationKinds = ['day', 'session', 'meal', 'plan', 'nutrition', 'planChange'] as const;
/** A request-local evidence ref mapped back to local data. `day` places a meal or session; `id` is never sent anywhere. */
export const citationSchema = z.object({
  kind: z.enum(citationKinds), id: z.string().min(1), label: z.string().min(1), day: z.iso.date().nullable(),
}).strict();
export type Citation = z.infer<typeof citationSchema>;

/**
 * `sending` is committed before the request and resolved with its outcome, so an interrupted launch never claims either way.
 * `notSentFailed` is used only when the question certainly never reached the AI provider.
 */
export const sendStates = ['sending', 'sent', 'notSentMatched', 'notSentFailed'] as const;
export type SendState = typeof sendStates[number];

export const fallbackReasons = [
  'timeout', 'refusal', 'invalidAnswer', 'capReached', 'disabled', 'notConfigured', 'notEnrolled', 'clockSkew', 'tooLarge',
  'unavailable', 'offline', 'consentRequired', 'interrupted', 'recordUnreadable',
] as const;
export type FallbackReason = typeof fallbackReasons[number];

const epochMs = z.number().int().nonnegative();
export const coachThreadSchema = z.object({
  id: z.string().min(1), createdAt: epochMs, planChangeNumber: z.number().int().positive().nullable(),
  closedAt: epochMs.nullable(), closedByEscalation: z.boolean(),
}).strict().refine((thread) => !thread.closedByEscalation || thread.closedAt !== null, { message: 'An escalated thread is closed' });
export type CoachThread = z.infer<typeof coachThreadSchema>;

const message = {
  id: z.string().min(1), threadId: z.string().min(1), position: z.number().int().positive(), text: z.string().min(1), createdAt: epochMs,
};
export const coachMessageSchema = z.discriminatedUnion('kind', [
  z.object({ ...message, kind: z.literal('owner'), sendState: z.enum(sendStates) }).strict(),
  z.object({ ...message, kind: z.literal('answer'), citations: z.array(citationSchema), insufficientData: z.boolean() }).strict(),
  z.object({ ...message, kind: z.literal('fallback'), reason: z.enum(fallbackReasons) }).strict(),
  z.object({
    ...message, kind: z.literal('escalation'), sign: textWarningSignSchema, source: z.enum(['chatMatcher', 'chatModel']),
    /** Null when slice 8 could not write its record; the card still shows (SAFE-8). */
    escalationId: z.string().min(1).nullable(), overridden: z.boolean(),
  }).strict(),
]);
export type CoachMessage = z.infer<typeof coachMessageSchema>;
export type CoachMessageOf<K extends CoachMessage['kind']> = Extract<CoachMessage, { kind: K }>;

const flag = z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1);
export const coachThreadRowSchema = z.object({
  id: z.string(), created_at: z.number(), plan_change_number: z.number().nullable(), closed_at: z.number().nullable(), closed_by_escalation: flag,
}).strict().transform((row) => ({
  id: row.id, createdAt: row.created_at, planChangeNumber: row.plan_change_number, closedAt: row.closed_at, closedByEscalation: row.closed_by_escalation,
})).pipe(coachThreadSchema);

export const coachMessageRowSchema = z.object({
  id: z.string(), thread_id: z.string(), position: z.number(), kind: z.string(), text: z.string(), created_at: z.number(),
  send_state: z.string().nullable(), citations_json: storedJsonSchema.nullable(), insufficient_data: flag.nullable(), fallback_reason: z.string().nullable(),
  warning_sign: z.string().nullable(), escalation_source: z.string().nullable(), escalation_id: z.string().nullable(), overridden: flag.nullable(),
}).strict().transform((row): unknown => {
  const base = { id: row.id, threadId: row.thread_id, position: row.position, kind: row.kind, text: row.text, createdAt: row.created_at };
  switch (row.kind) {
    case 'owner': return { ...base, sendState: row.send_state };
    case 'answer': return { ...base, citations: row.citations_json, insufficientData: row.insufficient_data };
    case 'fallback': return { ...base, reason: row.fallback_reason };
    default: return { ...base, sign: row.warning_sign, source: row.escalation_source, escalationId: row.escalation_id, overridden: row.overridden };
  }
}).pipe(coachMessageSchema);

export const coachThreadSummaryRowSchema = z.object({
  id: z.string().min(1), created_at: z.number().int(), plan_change_number: z.number().int().positive().nullable(),
  closed_by_escalation: flag, first_question: z.string().nullable(),
}).strict().transform((row) => ({
  id: row.id, createdAt: row.created_at, planChangeNumber: row.plan_change_number, closedByEscalation: row.closed_by_escalation, firstQuestion: row.first_question,
}));
export type CoachThreadSummary = z.output<typeof coachThreadSummaryRowSchema>;
