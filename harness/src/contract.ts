/** The harness's one door to the shared contract, plus the dev-only headers the contract does not hold yet. */
import { z } from 'zod';

export * from '../../lib/contracts/ai-proxy';
export { textWarningSignIds, type TextWarningSignId } from '../../lib/contracts/warning-signs';

export const providers = ['openai', 'anthropic'] as const;
export const providerSchema = z.enum(providers);
export type Provider = typeof providers[number];

export const devHeaders = {
  /** Request: which provider serves this call. Dev Worker only. */
  provider: 'x-motive-provider',
  /** Response: `UsageReport` as JSON. Dev Worker only. */
  usage: 'x-motive-usage',
} as const;

/** Billed totals over every upstream call and retry of one request. */
export const usageSchema = z.object({
  provider: providerSchema,
  model: z.string().min(1),
  /** Of every prompt and schema behind the route. */
  promptHash: z.string().min(1),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
});
export type UsageReport = z.infer<typeof usageSchema>;
