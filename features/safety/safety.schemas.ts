import { z } from 'zod';
import { storedJsonSchema } from '@/lib/contracts/stored-json';
import { dataWarningSignSchema, warningSignSchema, type DataWarningSignId } from '@/lib/contracts/warning-signs';
import type { DataSignParameters } from './safety.types';

export const escalationSourceSchema = z.enum(['chatMatcher', 'chatModel', 'foodText', 'weightData', 'underFloorData']);
export type EscalationSource = z.infer<typeof escalationSourceSchema>;

const time = z.number().int();
/** SAFE-8. There is deliberately no text and no reference to the message, draft or thread. */
export const escalationRowSchema = z.object({
  id: z.uuid(), warning_sign: warningSignSchema, tier: z.enum(['urgent', 'clinician']), source: escalationSourceSchema,
  occurred_at: time, overridden: z.union([z.literal(0), z.literal(1)]),
}).strict().transform((row) => ({
  id: row.id, sign: row.warning_sign, tier: row.tier, source: row.source, occurredAt: row.occurred_at, overridden: row.overridden === 1,
}));
export type Escalation = z.infer<typeof escalationRowSchema>;

const weightParameters = z.object({ deltaKg: z.number(), deltaPct: z.number() }).strict();
const underFloorParameters = z.object({ floorKcal: z.number().positive() }).strict();
/** Null when the figures aren't known. */
export const parametersSchema = (sign: DataWarningSignId): z.ZodType<DataSignParameters | null> =>
  (sign === 'suddenWeightChange' ? weightParameters : underFloorParameters).nullable();

export const episodeRowSchema = z.object({
  id: z.uuid(), warning_sign: dataWarningSignSchema, raised_at: time, cleared_at: time.nullable(), dismissed_at: time.nullable(),
  parameters_json: storedJsonSchema,
}).strict().transform((row, ctx) => {
  const parameters = parametersSchema(row.warning_sign).safeParse(row.parameters_json);
  if (!parameters.success) { ctx.addIssue({ code: 'custom', message: 'Invalid episode parameters' }); return z.NEVER; }
  return {
    id: row.id, sign: row.warning_sign, raisedAt: row.raised_at, clearedAt: row.cleared_at, dismissedAt: row.dismissed_at,
    parameters: parameters.data,
  };
});
/** Only what an open card needs: damage anywhere else in the row, or in its details, never hides the card (SAFE-6). */
export const openEpisodeRowSchema = z.object({ id: z.string(), warning_sign: dataWarningSignSchema, parameters_json: z.unknown() })
  .transform((row) => ({
    id: row.id, sign: row.warning_sign,
    parameters: storedJsonSchema.pipe(parametersSchema(row.warning_sign)).safeParse(row.parameters_json).data ?? null,
  }));
export type DataWarningEpisode = z.infer<typeof episodeRowSchema>;
