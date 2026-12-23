import type { z } from 'zod';
import { devHeaders, providers, type Provider, type ProxyPath, type UsageReport } from '../contract';
import { HarnessStop } from '../files';
import type { HarnessClient } from '../signing/client';
import type { Ledger } from './ledger';
import { isScoredError, type ScoredError } from './log';

/** Rejected before any model call, so nothing was billed. */
const unbilledErrors: readonly string[] = ['unauthorized', 'clockSkew', 'disabled', 'payloadTooLarge', 'invalidRequest'];
/** FDC outages are nobody's score; the call stays pending for the next run. This many in a row ends the run. */
const maxFdcFailuresInARow = 3;

/** Providers alternate who goes first, so neither gets the quieter hour. */
export const providerOrder = (index: number): readonly Provider[] => index % 2 ? [...providers].reverse() : providers;

export interface FinishedCall<Response> {
  latencyMs: number;
  usage: UsageReport | null;
  outcome: { ok: true; response: Response } | { ok: false; error: ScoredError };
}
interface CallSpec<Schema extends z.ZodType> { path: ProxyPath; body: unknown; provider: Provider; timeoutMs: number; worstCaseUsd: number; response: Schema }

/** Sends one budgeted call. Returns null when the call must be tried again later. */
export function createCaller(client: HarnessClient, ledger: Ledger) {
  const models = new Map<Provider, string>();
  let fdcFailures = 0;

  function checkUsage(usage: UsageReport, provider: Provider): void {
    if (usage.provider !== provider) throw new HarnessStop(`Asked for ${provider} but the Worker used ${usage.provider}. Is this the dev Worker?`);
    const model = models.get(provider) ?? usage.model;
    if (model !== usage.model) throw new HarnessStop(`${provider} changed model mid-run: ${model} → ${usage.model}`);
    models.set(provider, model);
  }

  return async function call<Schema extends z.ZodType>(spec: CallSpec<Schema>): Promise<FinishedCall<z.infer<Schema>> | null> {
    const reservation = ledger.reserve(spec.worstCaseUsd);
    const result = await client.call(spec.path, JSON.stringify(spec.body), spec.provider, spec.timeoutMs);
    const { latencyMs, usage } = result;
    const unbilled = !result.ok && unbilledErrors.includes(result.error);
    ledger.settle(reservation, usage?.costUsd ?? (unbilled ? 0 : spec.worstCaseUsd));
    if (usage) checkUsage(usage, spec.provider);

    if (result.ok) {
      fdcFailures = 0;
      if (!usage) throw new HarnessStop(`The Worker sent no valid ${devHeaders.usage} header, so provider and cost can't be proven. Use the dev Worker.`);
      const response = spec.response.safeParse(result.json);
      if (!response.success) throw new HarnessStop('The Worker answered in a shape the shared contract does not allow');
      return { latencyMs, usage, outcome: { ok: true, response: response.data } };
    }
    if (isScoredError(result.error)) {
      fdcFailures = 0;
      return { latencyMs, usage, outcome: { ok: false, error: result.error } };
    }
    if (result.error === 'fdcUnavailable' && ++fdcFailures < maxFdcFailuresInARow) return null;
    throw new HarnessStop(`Stopped on "${result.error}". Finished calls are saved; run the same command to resume.`);
  };
}
