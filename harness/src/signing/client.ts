import { createHash, randomBytes, sign, type KeyObject } from 'node:crypto';
import { canonicalRequest, connectionCheckSchema, devHeaders, proxyHeaders, proxyPaths, usageSchema, workerErrorSchema, type Provider, type ProxyErrorCode, type ProxyPath, type UsageReport } from '../contract';
import { HarnessStop } from '../files';

export function signedHeaders(key: KeyObject, parts: { method: string; path: string; body: string; timestampMs: number; nonce: string }): Record<string, string> {
  const bodyHash = createHash('sha256').update(parts.body).digest('hex');
  const timestamp = String(parts.timestampMs);
  const canonical = canonicalRequest({ method: parts.method, path: parts.path, bodyHash, timestamp, nonce: parts.nonce });
  return {
    [proxyHeaders.timestamp]: timestamp,
    [proxyHeaders.nonce]: parts.nonce,
    [proxyHeaders.bodyHash]: bodyHash,
    // Node signs ECDSA as DER by default, which is what the contract asks for.
    [proxyHeaders.signature]: sign('sha256', Buffer.from(canonical), key).toString('base64'),
  };
}

export type CallResult = { latencyMs: number; usage: UsageReport | null } & ({ ok: true; json: unknown } | {
  ok: false; error: ProxyErrorCode;
  /** True when the Worker itself answered. It reports usage whenever anything may have been billed, so no usage then means no cost. */
  answered: boolean;
});

export interface HarnessClient {
  check(): Promise<void>;
  call(path: ProxyPath, body: string, provider: Provider, timeoutMs: number): Promise<CallResult>;
}

interface Options { workerUrl: string; key: KeyObject; fetch?: typeof fetch; now?: () => number }

/** The dev Worker's origin. Plain HTTP only for `wrangler dev` on this machine. */
export function workerOrigin(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new HarnessStop(`Not a URL: ${value}`); }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new HarnessStop('The dev Worker URL must use https');
  return url.origin;
}

export function createClient({ workerUrl, key, fetch: send = fetch, now = Date.now }: Options): HarnessClient {
  const origin = workerOrigin(workerUrl);
  let clockOffsetMs = 0;

  async function once(method: 'GET' | 'POST', path: ProxyPath, body: string, provider: Provider, timeoutMs: number): Promise<CallResult & { serverTimeMs?: number }> {
    const headers = signedHeaders(key, { method, path, body, timestampMs: now() + clockOffsetMs, nonce: randomBytes(16).toString('hex') });
    headers[devHeaders.provider] = provider;
    if (method === 'POST') headers['content-type'] = 'application/json';
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    let status: number, text: string, usageHeader: string | null;
    try {
      const response = await send(origin + path, { method, headers, body: method === 'POST' ? body : undefined, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      text = await response.text();
      status = response.status;
      usageHeader = response.headers.get(devHeaders.usage);
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return { ok: false, error: timedOut ? 'timeout' : 'offline', answered: false, latencyMs: elapsed(), usage: null };
    }
    const latencyMs = elapsed();
    const usage = usageHeader === null ? null : usageSchema.safeParse(parseJson(usageHeader)).data ?? null;
    const json = parseJson(text);
    if (status === 200) return { ok: true, json, latencyMs, usage };
    const failure = workerErrorSchema.safeParse(json);
    // Anything but the contract's error body (a Cloudflare error page, say) never came from a provider.
    if (!failure.success) return { ok: false, error: 'offline', answered: false, latencyMs, usage };
    return { ok: false, error: failure.data.error, answered: true, serverTimeMs: failure.data.serverTimeMs, latencyMs, usage };
  }

  /** A skewed clock is corrected from the server's time and the call is sent once more. */
  async function withClock(method: 'GET' | 'POST', path: ProxyPath, body: string, provider: Provider, timeoutMs: number): Promise<CallResult> {
    const first = await once(method, path, body, provider, timeoutMs);
    if (first.ok || first.error !== 'clockSkew' || first.serverTimeMs === undefined) return first;
    clockOffsetMs = first.serverTimeMs - now();
    return once(method, path, body, provider, timeoutMs);
  }

  return {
    async check() {
      // Any provider will do: dev may have none configured, and the check itself never calls a model.
      const result = await withClock('GET', proxyPaths.check, '', 'openai', 15_000);
      if (!result.ok) throw new HarnessStop(`The dev Worker refused the connection check: ${result.error}`);
      if (!connectionCheckSchema.safeParse(result.json).success) throw new HarnessStop('The connection check answered in an unexpected shape');
    },
    call: (path, body, provider, timeoutMs) => withClock('POST', path, body, provider, timeoutMs),
  };
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}
