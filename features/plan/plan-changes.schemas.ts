import { z } from 'zod';
import { planChangeKinds, type PlanChangeRecord } from '@/lib/contracts/plan-change';
import { storedJsonSchema } from '@/lib/contracts/stored-json';

/**
 * The lifecycle part of a stored Plan Change. The snapshot stays opaque here: its kind's schema validates it
 * when it is explained, so an unreadable snapshot can never leave the single slot stuck (PLAN-5).
 */
export const planChangeRecordSchema: z.ZodType<PlanChangeRecord> = z.object({
  number: z.number().int().positive(),
  kind: z.enum(planChangeKinds),
  direction: z.enum(['up', 'down']).nullable(),
  state: z.enum(['proposed', 'applied', 'declined', 'superseded', 'reverted']),
  before: z.number().nullable(), after: z.number().nullable(),
  snapshot: z.unknown(),
  createdAt: z.number().int(), resolvedAt: z.number().int().nullable(), appliedAt: z.number().int().nullable(),
  supersededBy: z.enum(['nextReview', 'userEdit']).nullable(),
}).strict();

export const planChangeRowSchema = z.object({
  number: z.number(), kind: z.string(), direction: z.string().nullable(), state: z.string(),
  before_value: z.number().nullable(), after_value: z.number().nullable(), snapshot_json: storedJsonSchema.catch(null),
  created_at: z.number(), resolved_at: z.number().nullable(), applied_at: z.number().nullable(), superseded_by: z.string().nullable(),
}).strict().transform((row): unknown => ({
  number: row.number, kind: row.kind, direction: row.direction, state: row.state,
  before: row.before_value, after: row.after_value, snapshot: row.snapshot_json,
  createdAt: row.created_at, resolvedAt: row.resolved_at, appliedAt: row.applied_at, supersededBy: row.superseded_by,
})).pipe(planChangeRecordSchema);

export const planChangeHoldRowSchema = z.object({ kind: z.enum(planChangeKinds), held_at: z.number().int() }).strict()
  .transform((row) => ({ kind: row.kind, heldAt: row.held_at }));
