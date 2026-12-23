import { createHash, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import { canonicalRequest, proxyHeaders, proxyPaths, workerErrorCodes } from '@/lib/contracts/ai-proxy';
import { createProxyTransport, type ProxyTransportDependencies } from './transport';

const now = 1_800_000_000_000;
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const reply = (body: unknown, ok = true) => ({ ok, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const request = { use: 'aiCoach', path: proxyPaths.coaching, body: '{"q":"é"}', maxBytes: 100, timeoutMs: 1_000 } as const;

function setup(overrides: Partial<ProxyTransportDependencies> = {}) {
  const fetch = jest.fn<ReturnType<ProxyTransportDependencies['fetch']>, Parameters<ProxyTransportDependencies['fetch']>>(async () => reply({ fine: true }));
  const signer = jest.fn(async (text: string) => sign('sha256', Buffer.from(text), privateKey).toString('base64'));
  const deps: ProxyTransportDependencies = {
    origin: 'https://worker.example', provider: 'Anthropic',
    key: {
      sign: signer,
      sha256: async (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
      nonce: async () => randomBytes(16).toString('hex'),
    },
    consentGranted: async () => true, sendsAllowed: () => true, isOnline: async () => true, fetch, now: () => now, ...overrides,
  };
  return { transport: createProxyTransport(deps), fetch, signer };
}
const headersOf = (call: Parameters<ProxyTransportDependencies['fetch']>) => call[1].headers as Record<string, string>;

/** What the Worker does with the pinned public key. */
function verified([url, init]: Parameters<ProxyTransportDependencies['fetch']>): boolean {
  const headers = init.headers as Record<string, string>;
  const bodyHash = createHash('sha256').update((init.body as string | undefined) ?? '', 'utf8').digest('hex');
  return headers[proxyHeaders.bodyHash] === bodyHash && verify('sha256', Buffer.from(canonicalRequest({
    method: init.method!, path: new URL(url).pathname, bodyHash, timestamp: headers[proxyHeaders.timestamp], nonce: headers[proxyHeaders.nonce],
  })), publicKey, Buffer.from(headers[proxyHeaders.signature], 'base64'));
}

test('a send is signed over the exact bytes and never follows a redirect', async () => {
  const { transport, fetch } = setup();
  await expect(transport.send(request)).resolves.toEqual({ fine: true });
  expect(fetch.mock.calls[0]).toMatchObject(['https://worker.example/v1/coaching', { method: 'POST', body: request.body, redirect: 'error', credentials: 'omit' }]);
  expect(verified(fetch.mock.calls[0])).toBe(true);
});

test('the check is signed, empty, and needs neither a provider nor consent', async () => {
  const { transport, fetch } = setup({ provider: null, consentGranted: async () => false });
  fetch.mockResolvedValue(reply({ status: 'enrolled', serverTimeMs: now + 5 }));
  await expect(transport.check()).resolves.toEqual({ clockOffMs: 5 });
  expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET' });
  expect(fetch.mock.calls[0][1].body).toBeUndefined();
  expect(verified(fetch.mock.calls[0])).toBe(true);
  fetch.mockResolvedValue(reply({ status: 'maybe' }));
  await expect(transport.check()).rejects.toMatchObject({ code: 'upstream' });
});

test.each<[string, Partial<ProxyTransportDependencies>, { maxBytes?: number }, string]>([
  ['no provider', { provider: null }, {}, 'notConfigured'],
  ['no origin', { origin: undefined }, {}, 'notConfigured'],
  ['plain http', { origin: 'http://worker.example' }, {}, 'notConfigured'],
  ['an origin with a path', { origin: 'https://worker.example/api' }, {}, 'notConfigured'],
  ['no consent', { consentGranted: async () => false }, {}, 'consentRequired'],
  ['unreadable consent', { consentGranted: async () => { throw new Error('record closed'); } }, {}, 'consentRequired'],
  // 9 characters but 10 bytes: the limit is on what is sent.
  ['an oversize body', {}, { maxBytes: 9 }, 'payloadTooLarge'],
  ['delete-all running', { sendsAllowed: () => false }, {}, 'cancelled'],
])('%s is refused on the device before anything is signed or sent', async (_name, overrides, change, code) => {
  const { transport, fetch, signer } = setup(overrides);
  await expect(transport.send({ ...request, ...change })).rejects.toMatchObject({ code });
  expect(signer).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test.each(workerErrorCodes.filter((code) => code !== 'clockSkew'))('the Worker code %s passes through once, without a retry', async (code) => {
  const { transport, fetch } = setup();
  fetch.mockResolvedValue(reply({ error: code }, false));
  await expect(transport.send(request)).rejects.toMatchObject({ code });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each<[string, Partial<ProxyTransportDependencies>, string]>([
  ['an unknown error body', { fetch: async () => reply('<html>', false) }, 'upstream'],
  ['a failed request online', { fetch: async () => { throw new Error('dns'); } }, 'upstream'],
  ['a failed request offline', { fetch: async () => { throw new Error('dns'); }, isOnline: async () => false }, 'offline'],
  ['a key that cannot sign', { key: { sign: async () => { throw new Error('x'); }, sha256: async () => 'h', nonce: async () => 'n' } }, 'unauthorized'],
])('%s maps to a typed code', async (_name, overrides, code) => {
  await expect(setup(overrides).transport.send(request)).rejects.toMatchObject({ name: 'ProxyError', code });
});

test('clock skew retries once on the server time with a fresh nonce, then keeps the offset', async () => {
  const { transport, fetch } = setup();
  fetch.mockResolvedValueOnce(reply({ error: 'clockSkew', serverTimeMs: now + 300_000 }, false));
  await expect(transport.send(request)).resolves.toEqual({ fine: true });
  const [first, second] = fetch.mock.calls.map(headersOf);
  expect(first[proxyHeaders.timestamp]).toBe(String(now));
  expect(second[proxyHeaders.timestamp]).toBe(String(now + 300_000));
  expect(second[proxyHeaders.nonce]).not.toBe(first[proxyHeaders.nonce]);
  expect(verified(fetch.mock.calls[1])).toBe(true);
  await transport.send(request);
  expect(headersOf(fetch.mock.calls[2])[proxyHeaders.timestamp]).toBe(String(now + 300_000));
});

test('a second clock skew is reported, and a revoke between attempts stops the retry', async () => {
  const { transport, fetch } = setup();
  fetch.mockResolvedValue(reply({ error: 'clockSkew', serverTimeMs: now + 300_000 }, false));
  await expect(transport.send(request)).rejects.toMatchObject({ code: 'clockSkew' });
  expect(fetch).toHaveBeenCalledTimes(2);

  const consentGranted = jest.fn(async () => false).mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  const revoked = setup({ consentGranted });
  revoked.fetch.mockResolvedValue(reply({ error: 'clockSkew', serverTimeMs: now + 300_000 }, false));
  await expect(revoked.transport.send(request)).rejects.toMatchObject({ code: 'consentRequired' });
  expect(revoked.fetch).toHaveBeenCalledTimes(1);
});

test('a revoke while the key is signing stops the send', async () => {
  const { transport, fetch, signer } = setup({ consentGranted: jest.fn(async () => false).mockResolvedValueOnce(true) });
  await expect(transport.send(request)).rejects.toMatchObject({ code: 'consentRequired' });
  expect(signer).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

test('timeout, caller abort and delete-all each end a hanging request with their own code', async () => {
  const signals: AbortSignal[] = [];
  const hanging = () => setup({ fetch: (_url, init) => { signals.push(init.signal!); return new Promise(() => {}); } }).transport;
  await expect(hanging().send({ ...request, timeoutMs: 5 })).rejects.toMatchObject({ code: 'timeout' });

  const controller = new AbortController();
  const aborted = hanging().send({ ...request, signal: controller.signal });
  controller.abort();
  await expect(aborted).rejects.toMatchObject({ code: 'cancelled' });
  await expect(hanging().send({ ...request, signal: controller.signal })).rejects.toMatchObject({ code: 'cancelled' });

  const erased = hanging();
  const pending = erased.send(request);
  erased.cancelAll();
  await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
  expect(signals.every((signal) => signal.aborted)).toBe(true);
});

test('withdrawing one consent aborts only the requests of that use', async () => {
  const signals: AbortSignal[] = [];
  const { transport } = setup({ fetch: (_url, init) => { signals.push(init.signal!); return new Promise(() => {}); } });
  const coaching = transport.send(request);
  const recognition = transport.send({ ...request, use: 'foodRecognition' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  transport.cancelUse('aiCoach');
  await expect(coaching).rejects.toMatchObject({ code: 'consentRequired' });
  expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
  transport.cancelAll();
  await expect(recognition).rejects.toMatchObject({ code: 'cancelled' });
});

test('a request cancelled before signing never touches the key', async () => {
  const { transport, signer, fetch } = setup();
  const pending = transport.send(request);
  transport.cancelAll();
  await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(signer).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
