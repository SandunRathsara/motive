import { proxyLimits } from '../../../lib/contracts/ai-proxy';
import { usageMicroUsd, worstCaseMicroUsd } from '../cost';
import { budgetFor, type Env, type ProviderId } from '../env';
import { WorkerError, type WorkerErrorCode } from '../errors';
import type { ProxyGuard } from '../guard';
import { anthropic } from './anthropic';
import { openai } from './openai';
import type { FailureKind, ProviderAdapter, StructuredRequest } from './types';

export const adapters: Record<ProviderId, ProviderAdapter> = { openai, anthropic };

/** What one request was billed over every call and retry. Dev reports it to the harness; production never does. */
export interface UsageReport { provider: ProviderId; model: string; inputTokens: number; outputTokens: number; costUsd: number }

export interface ModelSession {
  /**
   * Reserves the worst case, calls the provider, settles the billed cost, and retries once.
   * `accept` returns undefined for an answer that breaks a rule the JSON schema can't express.
   */
  call<T>(request: StructuredRequest, accept: (json: unknown) => T | undefined): Promise<T>;
  /** Null until a call may have been billed. */
  usage(): UsageReport | null;
}

const codes: Record<FailureKind, WorkerErrorCode> = { timeout: 'timeout', refusal: 'refusal', rateLimit: 'upstream', upstream: 'upstream', invalidOutput: 'invalidOutput' };
const retryDelayMs = 500;
export const secondTry = '\n\nYour previous answer was cut off or broke a rule above. Answer again: follow every rule and be more concise.';

export function openModelSession(env: Env, guard: DurableObjectStub<ProxyGuard>, provider: ProviderId): ModelSession {
  const adapter = adapters[provider];
  const apiKey = provider === 'openai' ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY;
  const total = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

  async function attempt(request: StructuredRequest) {
    const { capMicroUsd, period } = budgetFor(env, Date.now());
    const textBytes = new TextEncoder().encode(request.system + request.text + JSON.stringify(request.schema)).length;
    const reserved = worstCaseMicroUsd(adapter.pricing, { textBytes, hasImage: request.imageBase64 !== undefined });
    const reservation = await guard.reserve(period, reserved, capMicroUsd);
    if (reservation !== 'reserved') throw new WorkerError(reservation);
    const outcome = await adapter.call(request, apiKey, AbortSignal.timeout(proxyLimits.upstreamTimeoutMs));
    const cost = outcome.usage ? usageMicroUsd(adapter.pricing, outcome.usage) : reserved;
    total.inputTokens += outcome.usage?.inputTokens ?? 0;
    total.outputTokens += outcome.usage?.outputTokens ?? 0;
    total.costMicroUsd += cost;
    if (cost !== reserved) await guard.settle(period, reserved, cost);
    return outcome;
  }

  return {
    async call<T>(request: StructuredRequest, accept: (json: unknown) => T | undefined): Promise<T> {
      if (!apiKey) throw new WorkerError('upstream');
      let next = request;
      for (let retriesLeft: number = proxyLimits.retries; ; retriesLeft--) {
        const outcome = await attempt(next);
        const accepted = outcome.ok ? accept(outcome.json) : undefined;
        if (accepted !== undefined) return accepted;
        const failed = outcome.ok ? { kind: 'invalidOutput' as const, retryable: true } : outcome;
        if (!failed.retryable || retriesLeft === 0) throw new WorkerError(codes[failed.kind]);
        if (failed.kind === 'invalidOutput') next = { ...request, system: request.system + secondTry };
        else await scheduler.wait(retryDelayMs);
      }
    },
    usage: () => total.costMicroUsd === 0 ? null : {
      provider, model: adapter.model, inputTokens: total.inputTokens, outputTokens: total.outputTokens, costUsd: total.costMicroUsd / 1_000_000,
    },
  };
}
