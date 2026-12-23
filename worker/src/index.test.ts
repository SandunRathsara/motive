import { reset, runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectionCheckSchema, proxyHeaders, proxyLimits, proxyPaths } from '../../lib/contracts/ai-proxy';
import {
  adminSign, anthropicReply, call, coachAnswer, coachingRequest, createDevice, devEnv, device, food, guard, openaiReply, productionEnv, send, signedRequest, stubUpstreams,
  type RequestOptions,
} from '../test/support';
import { adminPath } from './admin';
import { devHeaders } from './env';

afterEach(async () => { vi.unstubAllGlobals(); vi.restoreAllMocks(); await reset(); });

const staleMs = proxyLimits.clockSkewMs + 5_000;
const tooLong = { 'content-length': String(proxyLimits.textBodyBytes + 1) };
const wrongSignature = async (text: string) => (await createDevice()).sign(text);

describe('connection check', () => {
  it('confirms the enrolled key without calling an upstream', async () => {
    const calls = stubUpstreams();
    const reply = await call(proxyPaths.check);
    expect(reply.status).toBe(200);
    expect(Math.abs(connectionCheckSchema.parse(reply.json).serverTimeMs - Date.now())).toBeLessThan(5_000);
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(calls).toEqual({ model: [], fdc: [] });
  });

  it('reports a cap that no longer allows any call', async () => {
    expect(await call(proxyPaths.check, {}, await devEnv({ CAP_USD: '0.001' }))).toMatchObject({ status: 429, json: { error: 'capReached' } });
  });
});

describe('rejection order', () => {
  // Each request also has every later fault, so the answer proves which check ran first.
  const cases: { name: string; error: string; status: number; disabled?: true; options: RequestOptions }[] = [
    { name: 'kill switch', error: 'disabled', status: 503, disabled: true, options: { timestampMs: Date.now() - staleMs, headers: tooLong, sign: wrongSignature } },
    { name: 'timestamp in the past', error: 'clockSkew', status: 401, options: { timestampMs: Date.now() - staleMs, headers: tooLong, sign: wrongSignature } },
    { name: 'timestamp in the future', error: 'clockSkew', status: 401, options: { timestampMs: Date.now() + staleMs + 60_000, headers: tooLong, sign: wrongSignature } },
    { name: 'declared length', error: 'payloadTooLarge', status: 413, options: { headers: tooLong, sign: wrongSignature } },
    { name: 'signature', error: 'unauthorized', status: 401, options: { sign: wrongSignature } },
  ];

  it.each(cases)('$name', async ({ error, status, disabled, options }) => {
    const calls = stubUpstreams();
    if (disabled) await guard().setDisabled(true);
    const request = await signedRequest(proxyPaths.coaching, { body: coachingRequest(), ...options });
    const reply = await send(request);
    expect(reply).toMatchObject({ status, json: { error } });
    expect('serverTimeMs' in (reply.json as object)).toBe(error === 'clockSkew');
    expect(request.bodyUsed).toBe(false);
    expect(calls.model).toEqual([]);
  });

  it('rejects a replay before reading the body', async () => {
    stubUpstreams({ model: [() => anthropicReply(coachAnswer)] });
    const options = { body: coachingRequest(), nonce: 'a'.repeat(32), timestampMs: Date.now() };
    expect((await call(proxyPaths.coaching, options)).status).toBe(200);
    const replay = await signedRequest(proxyPaths.coaching, options);
    expect(await send(replay)).toMatchObject({ status: 401, json: { error: 'unauthorized' } });
    expect(replay.bodyUsed).toBe(false);
  });

  it('does not let a badly signed request use up a nonce', async () => {
    const nonce = 'b'.repeat(32);
    expect((await call(proxyPaths.check, { nonce, sign: wrongSignature })).status).toBe(401);
    expect((await call(proxyPaths.check, { nonce })).status).toBe(200);
  });

  it('rejects a body that does not match its signed hash', async () => {
    const calls = stubUpstreams();
    expect(await call(proxyPaths.coaching, { body: coachingRequest(), sentBody: JSON.stringify(coachingRequest({ question: 'Swapped?' })) }))
      .toMatchObject({ status: 401, json: { error: 'unauthorized' } });
    expect(calls.model).toEqual([]);
  });

  it('stops an undeclared oversize body while it streams', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(controller) { sent += 8_192; controller.enqueue(new Uint8Array(8_192)); } });
    expect(await call(proxyPaths.coaching, { body: 'x', sentBody: endless })).toMatchObject({ status: 413, json: { error: 'payloadTooLarge' } });
    expect(sent).toBeLessThan(proxyLimits.textBodyBytes * 4);
  });

  it.each(Object.values(proxyHeaders).flatMap((name) => [[name, null], [name, '!']] as [string, string | null][]))('rejects %s = %s', async (name, value) => {
    expect(await call(proxyPaths.check, { headers: { [name]: value } })).toMatchObject({ status: 401, json: { error: 'unauthorized' } });
  });

  it.each([['/v1/unknown', {}], ['/constructor', {}], [proxyPaths.coaching, {}], [proxyPaths.check, { body: {} }]] as [string, RequestOptions][])('has no route for %s %o', async (path, options) => {
    expect(await call(path, options)).toMatchObject({ status: 400, json: { error: 'invalidRequest' } });
  });

  it.each(['not json', '[]', '{}'])('rejects the body %s', async (body) => {
    for (const path of [proxyPaths.coaching, proxyPaths.recognition]) {
      expect(await call(path, { body })).toMatchObject({ status: 400, json: { error: 'invalidRequest' } });
    }
  });
});

describe('key pinning', () => {
  it('accepts several keys on dev and exactly one in production', async () => {
    const [first, second] = [await device(), await createDevice()];
    const both = `${first.publicKey},\n${second.publicKey}`;
    expect((await call(proxyPaths.check, { sign: second.sign }, await devEnv({ ENROLLED_PUBLIC_KEYS: both }))).status).toBe(200);
    expect((await call(proxyPaths.check, {}, await productionEnv())).status).toBe(200);
    for (const ENROLLED_PUBLIC_KEYS of [both, '', 'not-a-key', second.publicKey]) {
      expect((await call(proxyPaths.check, {}, await productionEnv({ ENROLLED_PUBLIC_KEYS }))).json).toEqual({ error: 'unauthorized' });
    }
  });
});

describe('dev-only headers', () => {
  const promptHash: unknown = expect.stringMatching(/^[0-9a-f]{64}$/);
  const override = (provider: string): RequestOptions => ({ body: coachingRequest(), headers: { [devHeaders.provider]: provider } });

  it('lets dev choose the provider and reports what the request was billed', async () => {
    const calls = stubUpstreams({ model: [() => openaiReply(coachAnswer)] });
    const reply = await call(proxyPaths.coaching, override('openai'));
    expect(new URL(calls.model[0].url).hostname).toBe('api.openai.com');
    expect(JSON.parse(reply.headers.get(devHeaders.usage) ?? '')).toEqual({ provider: 'openai', model: 'gpt-6.1-terra', inputTokens: 1_000, outputTokens: 100, costUsd: 0.0015, promptHash });
  });

  it('adds up every billed call, and reports them on an error too', async () => {
    stubUpstreams({ model: [() => anthropicReply('cut off', {}, 'max_tokens'), () => anthropicReply('cut off', {}, 'max_tokens')] });
    const reply = await call(proxyPaths.coaching, { body: coachingRequest() });
    expect(reply).toMatchObject({ status: 502, json: { error: 'invalidOutput' } });
    expect(JSON.parse(reply.headers.get(devHeaders.usage) ?? '')).toEqual({ provider: 'anthropic', model: 'claude-sonnet-5-5', inputTokens: 2_000, outputTokens: 200, costUsd: 0.006, promptHash });
  });

  it('hashes the prompts of the route, never what a request carries', async () => {
    const nothing = { items: [], unresolved: [] };
    stubUpstreams({ model: [() => anthropicReply(coachAnswer), () => anthropicReply(coachAnswer), () => anthropicReply(nothing), () => anthropicReply(nothing)] });
    const hashOf = async (path: string, body: object) =>
      (JSON.parse((await call(path, { body })).headers.get(devHeaders.usage) ?? '') as { promptHash: string }).promptHash;
    const coaching = await hashOf(proxyPaths.coaching, coachingRequest());
    const recognition = await hashOf(proxyPaths.recognition, { mode: 'sentence', text: 'rice' });
    expect(await hashOf(proxyPaths.coaching, coachingRequest({ question: 'Another one?' }))).toBe(coaching);
    expect(await hashOf(proxyPaths.recognition, { mode: 'addItem', text: 'tea' })).toBe(recognition);
    expect(recognition).not.toBe(coaching);
  });

  it('rejects an unknown provider on dev', async () => {
    expect((await call(proxyPaths.coaching, override('other'))).json).toEqual({ error: 'invalidRequest' });
  });

  it('ignores the override in production and never reports usage there', async () => {
    const calls = stubUpstreams({ model: [() => anthropicReply(coachAnswer), () => anthropicReply('', {}, 'refusal')] });
    const answered = await call(proxyPaths.coaching, override('openai'), await productionEnv());
    const refused = await call(proxyPaths.coaching, override('openai'), await productionEnv());
    expect([answered.status, refused.status]).toEqual([200, 422]);
    expect(calls.model.map(({ url }) => new URL(url).hostname)).toEqual(['api.anthropic.com', 'api.anthropic.com']);
    expect([answered, refused].map(({ headers }) => headers.has(devHeaders.usage))).toEqual([false, false]);
  });

  it('keeps the model endpoints off when no provider is configured', async () => {
    expect(await call(proxyPaths.coaching, { body: coachingRequest() }, await productionEnv({ PROVIDER: 'none' }))).toMatchObject({ status: 503, json: { error: 'disabled' } });
  });
});

describe('admin request', () => {
  const admin = (action: string, options: RequestOptions = {}) => call(adminPath, { body: { action }, sign: adminSign, ...options });

  it('switches the proxy off and on, and answers while it is off', async () => {
    expect((await admin('disable')).json).toMatchObject({ disabled: true });
    expect((await call(proxyPaths.check)).json).toEqual({ error: 'disabled' });
    expect((await admin('status')).json).toEqual({ disabled: true, period: 'test', billedUsd: 0, capUsd: 25 });
    expect((await admin('enable')).json).toMatchObject({ disabled: false });
    expect((await call(proxyPaths.check)).status).toBe(200);
  });

  it('accepts only the admin key and known actions', async () => {
    expect((await admin('disable', { sign: (text) => adminSign(text, 'another-admin-key-0123456789abcdef') })).status).toBe(401);
    expect((await admin('disable', { sign: (await device()).sign })).status).toBe(401);
    expect((await call(proxyPaths.check, { sign: adminSign })).status).toBe(401);
    expect((await call(adminPath, { body: { action: 'disable' }, sign: (text) => adminSign(text, 'short') }, await devEnv({ ADMIN_KEY: 'short' }))).status).toBe(401);
    expect((await admin('reset')).json).toEqual({ error: 'invalidRequest' });
    expect(await guard().isDisabled()).toBe(false);
  });
});

describe('content never stays or leaks', () => {
  const marker = 'SYNTHETIC-MARKER';

  it('stores three keys at most, writes nothing to the console and hides provider errors', async () => {
    const consoleCalls = (['debug', 'error', 'info', 'log', 'trace', 'warn'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    const recognized = {
      items: [{ name: marker, preparation: null, brand: null, search: 'rice', portion: '1 bowl', amount: 200, unit: 'g', grams: 200, assumptions: [], recipe: [], portionGuessed: true, identityUncertain: false }],
      unresolved: [],
    };
    const failed = () => new Response(marker, { status: 500 });
    stubUpstreams({
      model: [() => anthropicReply(recognized), () => anthropicReply({ item1: { fit: 'good', ids: [101] } }), failed, failed, () => { throw new Error(marker); }, () => { throw new Error(marker); }],
      fdc: () => [food(101, 'Rice, white, cooked')],
    });
    expect((await call(proxyPaths.recognition, { body: { mode: 'sentence', text: marker } })).status).toBe(200);
    for (let request = 0; request < 2; request++) {
      expect(await call(proxyPaths.coaching, { body: coachingRequest({ question: marker }) })).toMatchObject({ status: 502, json: { error: 'upstream' } });
    }
    await call(adminPath, { body: { action: 'enable' }, sign: adminSign });

    const stored = await runInDurableObject(guard(), (_, state) => [...state.storage.kv.list()]);
    expect(stored.map(([key]) => key).sort()).toEqual(['killSwitch', 'nonces', 'spend']);
    expect(JSON.stringify(stored)).not.toContain(marker);
    expect(consoleCalls.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });
});
