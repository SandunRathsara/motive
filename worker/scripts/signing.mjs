import { createHash, randomUUID } from 'node:crypto';

/**
 * Signed headers for one request. This repeats `canonicalRequest` and `proxyHeaders` from lib/contracts/ai-proxy/protocol.ts,
 * because Node can't load that TypeScript file as is. If the two ever differ, the Worker answers `unauthorized`.
 */
export function signedHeaders({ method, path, body, sign }) {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const timestamp = String(Date.now());
  const nonce = randomUUID().replaceAll('-', '');
  return {
    'x-motive-timestamp': timestamp,
    'x-motive-nonce': nonce,
    'x-motive-body-sha256': bodyHash,
    'x-motive-signature': sign(['motive-v1', method, path, bodyHash, timestamp, nonce].join('\n')),
  };
}

/** Only https, so nothing signed travels in the clear. */
export function workerOrigin(value) {
  const url = URL.canParse(value ?? '') ? new URL(value) : null;
  return url?.protocol === 'https:' ? url.origin : null;
}

export function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
