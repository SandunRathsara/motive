import { proxyLimits } from '../../lib/contracts/ai-proxy';

/** USD per million tokens, which is also micro-USD per token. */
export interface Pricing { input: number; output: number; maxImageTokens: number }
export interface Usage { inputTokens: number; outputTokens: number }

export const noUsage: Usage = { inputTokens: 0, outputTokens: 0 };

/** Covers message framing and the provider's own structured-output instructions. */
const overheadTokens = 1_000;

export const usageMicroUsd = (pricing: Pricing, usage: Usage): number =>
  Math.ceil(usage.inputTokens * pricing.input + usage.outputTokens * pricing.output);

/** A token is at least one byte of UTF-8, so the byte count bounds the text tokens from above. */
export const worstCaseMicroUsd = (pricing: Pricing, request: { textBytes: number; hasImage: boolean }): number =>
  usageMicroUsd(pricing, {
    inputTokens: request.textBytes + overheadTokens + (request.hasImage ? pricing.maxImageTokens : 0),
    outputTokens: proxyLimits.outputTokens,
  });
