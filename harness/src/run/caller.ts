import type { z } from 'zod';
import { devHeaders, providers, proxyPaths, type Provider, type ProxyPath, type UsageReport } from '../contract';
import { HarnessStop } from '../files';
import type { HarnessClient } from '../signing/client';
import type { Ledger } from './ledger';
import { isOutageError, isScoredError, type RunLog, type ScoredError } from './log';

/** This many outages in a row for one provider end the run: a wrong key or a long outage won't fix itself. */
const maxOutagesInARow = 3;

/** Providers alternate who goes first, so neither gets the quieter hour. */
export const providerOrder = (index: number): readonly Provider[] => index % 2 ? [...providers].reverse() : providers;

export interface FinishedCall<Response> {
  latencyMs: number;
  usage: UsageReport | null;
  outcome: { ok: true; response: Response } | { ok: false; error: ScoredError };
}
interface CallSpec<Schema extends z.ZodType> { key: string; path: ProxyPath; body: unknown; provider: Provider; timeoutMs: number; worstCaseUsd: number; response: Schema }

/** Sends one budgeted call. Returns null after an outage, which leaves the call pending for the next run. */
export function createCaller(client: HarnessClient, ledger: Ledger, log: RunLog) {
  const models = new Map<Provider, string>();
  const promptHashes = new Map<ProxyPath, string>();
  const outages = new Map<Provider, number>();
  // A resumed run is held to what its finished calls used.
  for (const entry of log.entries) {
    if (entry.type === 'outage' || !entry.usage) continue;
    models.set(entry.provider, entry.usage.model);
    promptHashes.set(entry.type === 'coaching' ? proxyPaths.coaching : proxyPaths.recognition, entry.usage.promptHash);
  }

  function checkUsage(usage: UsageReport, provider: Provider, path: ProxyPath): void {
    if (usage.provider !== provider) throw new HarnessStop(`Asked for ${provider} but the Worker used ${usage.provider}. Is this the dev Worker?`);
    const model = models.get(provider) ?? usage.model;
    if (model !== usage.model) throw new HarnessStop(`${provider} changed model mid-run: ${model} → ${usage.model}`);
    models.set(provider, model);
    const promptHash = promptHashes.get(path) ?? usage.promptHash;
    if (promptHash !== usage.promptHash) throw new HarnessStop(`The Worker's prompts or schemas for ${path} changed mid-run. Redeploy the earlier ones, or start a new run directory.`);
    promptHashes.set(path, promptHash);
  }

  return async function call<Schema extends z.ZodType>(spec: CallSpec<Schema>): Promise<FinishedCall<z.infer<Schema>> | null> {
    const reservation = ledger.reserve(spec.worstCaseUsd);
    const result = await client.call(spec.path, JSON.stringify(spec.body), spec.provider, spec.timeoutMs);
    const { latencyMs, usage } = result;
    ledger.settle(reservation, usage?.costUsd ?? (!result.ok && result.answered ? 0 : spec.worstCaseUsd));
    if (usage) checkUsage(usage, spec.provider, spec.path);

    if (!result.ok && isOutageError(result.error)) {
      log.addOutage(spec.key, spec.provider, result.error);
      const inARow = (outages.get(spec.provider) ?? 0) + 1;
      if (inARow >= maxOutagesInARow) throw new HarnessStop(`Stopped after ${inARow} "${result.error}" failures in a row for ${spec.provider}. Check its key and limits, then run the same command to resume.`);
      outages.set(spec.provider, inARow);
      return null;
    }
    if (result.ok) {
      outages.delete(spec.provider);
      if (!usage) throw new HarnessStop(`The Worker sent no valid ${devHeaders.usage} header, so provider and cost can't be proven. Use the dev Worker.`);
      const response = spec.response.safeParse(result.json);
      if (!response.success) throw new HarnessStop('The Worker answered in a shape the shared contract does not allow');
      return { latencyMs, usage, outcome: { ok: true, response: response.data } };
    }
    if (isScoredError(result.error)) {
      outages.delete(spec.provider);
      return { latencyMs, usage, outcome: { ok: false, error: result.error } };
    }
    throw new HarnessStop(`Stopped on "${result.error}". Finished calls are saved; run the same command to resume.`);
  };
}
