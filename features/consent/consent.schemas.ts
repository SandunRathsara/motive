import { z } from 'zod';

export const consentKindSchema = z.enum(['foodRecognition', 'aiCoach']);
export type ConsentKind = z.infer<typeof consentKindSchema>;
export type ConsentStatus = 'granted' | 'notAsked' | 'revoked' | 'termsChanged';

const time = z.number().int().nonnegative();
export const consentRowSchema = z.object({
  id: z.number().int().positive(),
  kind: consentKindSchema,
  provider: z.string().min(1),
  terms_version: z.string().min(1),
  granted_at: time,
  revoked_at: time.nullable(),
}).strict().transform(({ terms_version, granted_at, revoked_at, ...row }) => ({
  ...row, termsVersion: terms_version, grantedAt: granted_at, revokedAt: revoked_at,
}));
export type ConsentRecord = z.output<typeof consentRowSchema>;
