import { canonicalRequest, proxyHeaders, proxyLimits } from '../../lib/contracts/ai-proxy';
import { isDev, type Env } from './env';
import { WorkerError } from './errors';

export interface SignedHeaders { timestamp: string; timestampMs: number; nonce: string; bodyHash: string; signature: Uint8Array }

export function decodeBase64(value: string): Uint8Array | null {
  try { return Uint8Array.from(atob(value), (character) => character.charCodeAt(0)); } catch { return null; }
}

/** Second check, after the kill switch: a parsable timestamp within the window. Skew returns the server time. */
export function checkTimestamp(request: Request, nowMs: number): number {
  const timestamp = request.headers.get(proxyHeaders.timestamp);
  if (timestamp === null || !/^\d{1,15}$/.test(timestamp)) throw new WorkerError('unauthorized');
  if (Math.abs(nowMs - Number(timestamp)) > proxyLimits.clockSkewMs) throw new WorkerError('clockSkew', nowMs);
  return Number(timestamp);
}

/** Third check: a declared length over the endpoint's cap. An undeclared one is still stopped while streaming. */
export function checkDeclaredLength(request: Request, limitBytes: number): void {
  const declared = request.headers.get('content-length');
  if (declared === null) return;
  if (!/^\d+$/.test(declared)) throw new WorkerError('invalidRequest');
  if (Number(declared) > limitBytes) throw new WorkerError('payloadTooLarge');
}

export function readSignedHeaders(request: Request, timestampMs: number): SignedHeaders {
  const nonce = request.headers.get(proxyHeaders.nonce) ?? '';
  const bodyHash = request.headers.get(proxyHeaders.bodyHash) ?? '';
  const signature = decodeBase64(request.headers.get(proxyHeaders.signature) ?? '');
  if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(bodyHash) || !signature?.length) throw new WorkerError('unauthorized');
  return { timestamp: request.headers.get(proxyHeaders.timestamp) ?? '', timestampMs, nonce, bodyHash, signature };
}

const signedBytes = (request: Request, path: string, { bodyHash, timestamp, nonce }: SignedHeaders): Uint8Array =>
  new TextEncoder().encode(canonicalRequest({ method: request.method, path, bodyHash, timestamp, nonce }));

/** CryptoKit and Node sign in DER; WebCrypto verifies the fixed 64-byte r‖s form. Null when it isn't strict P-256 DER. */
export function derToRawSignature(der: Uint8Array): Uint8Array | null {
  if (der[0] !== 0x30 || der[1] !== der.length - 2) return null;
  const raw = new Uint8Array(64);
  let offset = 2;
  for (const end of [32, 64]) {
    const length = der[offset + 1];
    if (der[offset] !== 0x02 || !length) return null;
    let integer = der.subarray(offset + 2, offset + 2 + length);
    if (integer.length !== length) return null;
    offset += 2 + length;
    while (integer.length > 1 && integer[0] === 0) integer = integer.subarray(1);
    if (integer.length > 32) return null;
    raw.set(integer, end - integer.length);
  }
  return offset === der.length ? raw : null;
}

/** Fails closed: production accepts exactly one pinned key, so a pinning mistake rejects everything. */
async function pinnedKeys(env: Env): Promise<CryptoKey[]> {
  const entries = env.ENROLLED_PUBLIC_KEYS?.split(/[\s,]+/).filter(Boolean) ?? [];
  if (!isDev(env) && entries.length !== 1) return [];
  const keys = await Promise.all(entries.map(async (entry) => {
    const der = decodeBase64(entry);
    if (!der) return null;
    try { return await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); } catch { return null; }
  }));
  return keys.filter((key) => key !== null);
}

/** Fourth check: the pinned device key signed method, path, body hash, timestamp and nonce. */
export async function checkDeviceSignature(request: Request, path: string, headers: SignedHeaders, env: Env): Promise<void> {
  const raw = derToRawSignature(headers.signature);
  if (raw) {
    const data = signedBytes(request, path, headers);
    for (const key of await pinnedKeys(env)) {
      if (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, raw, data)) return;
    }
  }
  throw new WorkerError('unauthorized');
}

/** The owner's Mac signs the same canonical string with HMAC-SHA256 and the admin key. */
export async function checkAdminSignature(request: Request, path: string, headers: SignedHeaders, env: Env): Promise<void> {
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 32) throw new WorkerError('unauthorized');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.ADMIN_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('HMAC', key, headers.signature, signedBytes(request, path, headers))) throw new WorkerError('unauthorized');
}
