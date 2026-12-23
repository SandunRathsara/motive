import {
  canonicalRequest, connectionCheckSchema, ProxyError, proxyHeaders, proxyPaths, workerErrorSchema,
  type ProxyErrorCode, type ProxyPath,
} from '@/lib/contracts/ai-proxy';
import type { ProxyKeyAdapter } from '@/lib/native/proxy-key';
import type { AiProvider, ProxyUse } from './provider';

export interface ProxyTransportDependencies {
  /** The build's Worker origin; undefined or not https means nothing can be sent. */
  origin: string | undefined;
  provider: AiProvider | null;
  key: Pick<ProxyKeyAdapter, 'sign' | 'sha256' | 'nonce'>;
  /** Injected because lib can't import features. A rejection counts as no consent. */
  consentGranted(use: ProxyUse): Promise<boolean>;
  /** False while delete-all runs, so a late request can't recreate the destroyed key. */
  sendsAllowed(): boolean;
  isOnline(): Promise<boolean>;
  fetch(url: string, init: RequestInit): Promise<Pick<Response, 'ok' | 'text'>>;
  now(): number;
}
export interface ProxySend {
  use: ProxyUse;
  path: ProxyPath;
  /** The exact serialized request: these bytes are hashed, signed and sent. */
  body: string;
  maxBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
}
/** Rejects only with `ProxyError`. */
export interface ProxyTransport {
  /** Returns the Worker's parsed but unvalidated JSON; the caller owns its schema. */
  send(request: ProxySend): Promise<unknown>;
  /** Signed and empty: needs no provider or consent because it carries no data. `clockOffMs` is server minus device time. */
  check(options?: { signal?: AbortSignal }): Promise<{ clockOffMs: number }>;
  /** Ends every request in flight as `cancelled` and forgets the learned clock offset. */
  cancelAll(): void;
  /** Consent for this use was withdrawn: ends its requests in flight as `consentRequired`. */
  cancelUse(use: ProxyUse): void;
}

const checkTimeoutMs = 10_000;
interface Call { method: 'GET' | 'POST'; path: ProxyPath; body: string; use: ProxyUse | null; timeoutMs: number; signal?: AbortSignal }

const parseJson = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };

export function createProxyTransport(deps: ProxyTransportDependencies): ProxyTransport {
  // Origin only: a path here would make the signed path differ from the requested one.
  const origin = /^https:\/\/[^/\s?#]+\/?$/.test(deps.origin ?? '') ? deps.origin!.replace(/\/$/, '') : null;
  let clockOffsetMs = 0;
  const inFlight = new Map<(code: ProxyErrorCode) => void, ProxyUse | null>();

  /** The device can't authenticate without its key, whatever the native reason; Settings shows that reason. */
  const keyed = async <T>(work: Promise<T>): Promise<T> => {
    try { return await work; } catch { throw new ProxyError('unauthorized'); }
  };

  const requireConsent = async (use: ProxyUse | null) => {
    if (use && !await deps.consentGranted(use).catch(() => false)) throw new ProxyError('consentRequired');
  };

  async function attempt(call: Call, bodyHash: string, signal: AbortSignal): Promise<unknown> {
    // Before every signature, so a revoke also stops the clock-skew retry.
    await requireConsent(call.use);
    const nonce = await keyed(deps.key.nonce());
    if (signal.aborted) throw new ProxyError('cancelled');
    const timestamp = String(deps.now() + clockOffsetMs);
    const signature = await keyed(deps.key.sign(canonicalRequest({ method: call.method, path: call.path, bodyHash, timestamp, nonce })));
    // Again last thing: a revoke committed while the key was signing must win.
    await requireConsent(call.use);
    if (signal.aborted) throw new ProxyError('cancelled');
    let ok: boolean;
    let text: string;
    try {
      const response = await deps.fetch(`${origin}${call.path}`, {
        method: call.method,
        headers: {
          ...(call.method === 'POST' ? { 'content-type': 'application/json' } : {}),
          [proxyHeaders.timestamp]: timestamp, [proxyHeaders.nonce]: nonce,
          [proxyHeaders.bodyHash]: bodyHash, [proxyHeaders.signature]: signature,
        },
        ...(call.method === 'POST' ? { body: call.body } : {}),
        // Never forward a signed body to another host, and never attach cookies.
        redirect: 'error', credentials: 'omit', signal,
      });
      ok = response.ok;
      text = await response.text();
    } catch { throw new ProxyError(await deps.isOnline() ? 'upstream' : 'offline'); }
    const payload = parseJson(text);
    if (ok) return payload;
    const failure = workerErrorSchema.safeParse(payload);
    throw failure.success ? new ProxyError(failure.data.error, failure.data.serverTimeMs) : new ProxyError('upstream');
  }

  async function exchange(call: Call, signal: AbortSignal): Promise<unknown> {
    const bodyHash = await keyed(deps.key.sha256(call.body));
    try { return await attempt(call, bodyHash, signal); } catch (error) {
      if (!(error instanceof ProxyError) || error.code !== 'clockSkew' || error.serverTimeMs === undefined) throw error;
      // One retry on the server's clock, with a fresh nonce. The Worker rejected the first before reading its body.
      clockOffsetMs = error.serverTimeMs - deps.now();
      return attempt(call, bodyHash, signal);
    }
  }

  async function run(call: Call): Promise<unknown> {
    if (!origin) throw new ProxyError('notConfigured');
    if (!deps.sendsAllowed() || call.signal?.aborted) throw new ProxyError('cancelled');
    const controller = new AbortController();
    let stop!: (code: ProxyErrorCode) => void;
    // Racing keeps the timeout and cancellation prompt even while a native call is pending.
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = (code) => { reject(new ProxyError(code)); controller.abort(); };
    });
    const cancel = () => stop('cancelled');
    const timer = setTimeout(() => stop('timeout'), call.timeoutMs);
    call.signal?.addEventListener('abort', cancel);
    inFlight.set(stop, call.use);
    try { return await Promise.race([exchange(call, controller.signal), stopped]); }
    catch (error) { throw error instanceof ProxyError ? error : new ProxyError('upstream'); }
    finally {
      clearTimeout(timer);
      call.signal?.removeEventListener('abort', cancel);
      inFlight.delete(stop);
    }
  }

  return {
    async send({ use, path, body, maxBytes, timeoutMs, signal }) {
      if (deps.provider === null || !origin) throw new ProxyError('notConfigured');
      if (new TextEncoder().encode(body).length > maxBytes) throw new ProxyError('payloadTooLarge');
      return run({ method: 'POST', path, body, use, timeoutMs, signal });
    },
    async check({ signal } = {}) {
      const parsed = connectionCheckSchema.safeParse(await run({
        method: 'GET', path: proxyPaths.check, body: '', use: null, timeoutMs: checkTimeoutMs, signal,
      }));
      if (!parsed.success) throw new ProxyError('upstream');
      return { clockOffMs: parsed.data.serverTimeMs - deps.now() };
    },
    cancelAll() {
      clockOffsetMs = 0;
      [...inFlight.keys()].forEach((stop) => stop('cancelled'));
    },
    cancelUse(use) {
      [...inFlight].forEach(([stop, inUse]) => { if (inUse === use) stop('consentRequired'); });
    },
  };
}
