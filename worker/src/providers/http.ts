import { noUsage, type Usage } from '../cost';
import type { FailureKind, ProviderOutcome } from './types';

const failure = (kind: FailureKind, retryable: boolean, usage: Usage | null): ProviderOutcome => ({ ok: false, kind, retryable, usage });

/** The provider's error text is discarded unread: it can echo the prompt. */
export async function postJson(url: string, headers: Record<string, string>, body: object, signal: AbortSignal): Promise<{ payload: unknown } | { outcome: ProviderOutcome }> {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
    if (response.ok) return { payload: await response.json() };
    await response.body?.cancel();
    if (response.status === 429) return { outcome: failure('rateLimit', true, noUsage) };
    // 529 is refused up front. Another 5xx can follow work already done, so its cost is unknown.
    const billable = response.status >= 500 && response.status !== 529;
    return { outcome: failure('upstream', response.status >= 500, billable ? null : noUsage) };
  } catch (error) {
    const timedOut = signal.aborted || (error instanceof Error && error.name === 'TimeoutError');
    // A timeout already used the whole wait, so only a dropped connection is worth a second try.
    return { outcome: timedOut ? failure('timeout', false, null) : failure('upstream', true, null) };
  }
}

/** The model answered but the answer can't be used. */
export const unusable = (usage: Usage | null): ProviderOutcome => failure('invalidOutput', true, usage);
export const refused = (usage: Usage | null): ProviderOutcome => failure('refusal', false, usage);

export function parsedAnswer(text: string, usage: Usage | null): ProviderOutcome {
  try { return { ok: true, json: JSON.parse(text), usage }; } catch { return unusable(usage); }
}
