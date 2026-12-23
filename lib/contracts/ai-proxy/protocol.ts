import { z } from 'zod';

export const proxyPaths = { check: '/v1/check', recognition: '/v1/recognition', coaching: '/v1/coaching' } as const;
export type ProxyPath = typeof proxyPaths[keyof typeof proxyPaths];

export const proxyHeaders = {
  timestamp: 'x-motive-timestamp',
  nonce: 'x-motive-nonce',
  /** Lowercase hex SHA-256 of the exact body bytes (of zero bytes for the connection check). */
  bodyHash: 'x-motive-body-sha256',
  /** Base64 DER ECDSA P-256/SHA-256 signature over `canonicalRequest`. */
  signature: 'x-motive-signature',
} as const;

/** The exact string both sides sign and verify. `timestamp` is Unix epoch milliseconds in decimal. */
export function canonicalRequest(parts: { method: string; path: string; bodyHash: string; timestamp: string; nonce: string }): string {
  return ['motive-v1', parts.method.toUpperCase(), parts.path, parts.bodyHash, parts.timestamp, parts.nonce].join('\n');
}

export const proxyLimits = {
  clockSkewMs: 60_000,
  textBodyBytes: 32 * 1024,
  /** Decoded JPEG bytes. */
  imageBytes: 1_500_000,
  /** Whole photo request: base64 overhead plus the caption and JSON envelope. */
  imageBodyBytes: 2_040_000,
  outputTokens: 600,
  upstreamTimeoutMs: 30_000,
  retries: 1,
  monthlyCapUsd: 10,
  coachTurns: 6,
} as const;

/** Slice 7 decision 3: the one size photos are stored, sent and benchmarked at. */
export const photoFormat = { longEdgePx: 1568, jpegQuality: 0.8, maxBytes: proxyLimits.imageBytes } as const;

/** Codes the Worker returns. */
export const workerErrorCodes = ['unauthorized', 'clockSkew', 'capReached', 'disabled', 'payloadTooLarge', 'invalidRequest', 'timeout', 'upstream', 'refusal', 'invalidOutput', 'fdcUnavailable'] as const;
/** Everything a service contract can fail with; the extra codes are decided on the device. */
export const proxyErrorCodes = [...workerErrorCodes, 'offline', 'consentRequired', 'notConfigured', 'cancelled'] as const;
export type ProxyErrorCode = typeof proxyErrorCodes[number];

export const workerErrorSchema = z.object({
  error: z.enum(workerErrorCodes),
  /** Present on `clockSkew` only. */
  serverTimeMs: z.number().int().optional(),
}).strict();
export const connectionCheckSchema = z.object({ status: z.literal('enrolled'), serverTimeMs: z.number().int() }).strict();

/** Never carries a provider message, body or header (DATA-7). */
export class ProxyError extends Error {
  constructor(readonly code: ProxyErrorCode, readonly serverTimeMs?: number) { super(code); this.name = 'ProxyError'; }
}
