import { coachingResponseSchema, proxyPaths } from '../contract';
import type { CoachingFixture } from '../coaching/fixtures';
import type { HarnessClient } from '../signing/client';
import { createCaller, providerOrder } from './caller';
import { worstCaseUsd, type Ledger } from './ledger';
import { coachingKey, type RunLog } from './log';

/** Long enough for the Worker's own 30 s timeout and one retry. */
const attemptMs = 65_000;

interface Options { fixtures: readonly CoachingFixture[]; client: HarnessClient; ledger: Ledger; log: RunLog; progress: (line: string) => void }

export async function runBakeOff({ fixtures, client, ledger, log, progress }: Options): Promise<void> {
  const call = createCaller(client, ledger);
  for (const [index, fixture] of fixtures.entries()) {
    for (const provider of providerOrder(index)) {
      const key = coachingKey(provider, fixture.id);
      if (log.get(key)) continue;
      progress(`${index + 1}/${fixtures.length} ${key} · $${ledger.spentUsd.toFixed(2)} spent`);
      const finished = await call({ path: proxyPaths.coaching, body: fixture.request, provider, timeoutMs: attemptMs, worstCaseUsd: worstCaseUsd.coaching, response: coachingResponseSchema });
      if (finished) log.add({ type: 'coaching', key, at: new Date().toISOString(), provider, fixtureId: fixture.id, ...finished });
    }
  }
}
