import { reset } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxyLimits } from '../../../lib/contracts/ai-proxy';
import { anthropicReply, devEnv, guard, openaiReply, stubUpstreams } from '../../test/support';
import { worstCaseMicroUsd } from '../cost';
import { providerIds, type ProviderId } from '../env';
import { adapters, openModelSession } from './structured-call';
import type { StructuredRequest } from './types';

afterEach(async () => { vi.unstubAllGlobals(); await reset(); });

const request: StructuredRequest = { name: 'test', system: 'Rules', text: 'Question', schema: { type: 'object', properties: {}, required: [], additionalProperties: false } };
const billed = { inputTokens: 1_000, outputTokens: 100 };
const answer = { value: 1 };
const reply = { anthropic: anthropicReply, openai: openaiReply };
const timeout = (): Response => { throw Object.assign(new Error('late'), { name: 'TimeoutError' }); };
const dropped = (): Response => { throw new TypeError('Network connection lost'); };

const refusals: Record<ProviderId, () => Response> = {
  anthropic: () => anthropicReply('', {}, 'refusal'),
  openai: () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }], usage: { input_tokens: 1_000, output_tokens: 100 } }),
};
const truncated: Record<ProviderId, () => Response> = {
  anthropic: () => anthropicReply('{"value":', {}, 'max_tokens'),
  openai: () => openaiReply('{"value":', {}, 'incomplete'),
};

describe.each(providerIds)('%s adapter', (provider) => {
  const run = async (response: () => Response, overrides: Partial<StructuredRequest> = {}) => {
    const calls = stubUpstreams({ model: [response] });
    const outcome = await adapters[provider].call({ ...request, ...overrides }, 'synthetic-key', new AbortController().signal);
    return { outcome, sent: calls.model[0] };
  };

  it.each([
    ['success', () => reply[provider](answer), { ok: true, json: answer, usage: billed }],
    ['refusal', refusals[provider], { ok: false, kind: 'refusal', retryable: false, usage: billed }],
    ['truncated answer', truncated[provider], { ok: false, kind: 'invalidOutput', retryable: true, usage: billed }],
    ['answer that is not JSON', () => reply[provider]('Sorry'), { ok: false, kind: 'invalidOutput', retryable: true, usage: billed }],
    ['unknown payload', () => Response.json({ hello: 1 }), { ok: false, kind: 'invalidOutput', retryable: true, usage: null }],
    ['payload that is not JSON', () => new Response('<html>'), { ok: false, kind: 'upstream', retryable: true, usage: null }],
    ['rate limit', () => new Response('', { status: 429 }), { ok: false, kind: 'rateLimit', retryable: true, usage: { inputTokens: 0, outputTokens: 0 } }],
    ['overload', () => new Response('', { status: 529 }), { ok: false, kind: 'upstream', retryable: true, usage: { inputTokens: 0, outputTokens: 0 } }],
    ['server error', () => new Response('', { status: 500 }), { ok: false, kind: 'upstream', retryable: true, usage: null }],
    ['rejected request', () => new Response('', { status: 400 }), { ok: false, kind: 'upstream', retryable: false, usage: { inputTokens: 0, outputTokens: 0 } }],
    ['timeout', timeout, { ok: false, kind: 'timeout', retryable: false, usage: null }],
    ['dropped connection', dropped, { ok: false, kind: 'upstream', retryable: true, usage: null }],
  ] as [string, () => Response, object][])('maps a %s', async (_, response, expected) => {
    expect((await run(response)).outcome).toEqual(expected);
  });

  it('pins the model and output limit, sends the image and asks for no storage', async () => {
    const { sent } = await run(() => reply[provider](answer), { imageBase64: '/9j/AAAA' });
    const body = JSON.parse(sent.body) as Record<string, unknown>;
    expect(body.model).toBe(adapters[provider].model);
    expect(sent.body).toContain('/9j/AAAA');
    if (provider === 'openai') {
      expect(body).toMatchObject({ store: false, max_output_tokens: proxyLimits.outputTokens, prompt_cache_options: { mode: 'explicit' }, text: { format: { strict: true, schema: request.schema } } });
      expect(sent.headers.get('authorization')).toBe('Bearer synthetic-key');
    } else {
      expect(body).toMatchObject({ max_tokens: proxyLimits.outputTokens, thinking: { type: 'between_tools' }, output_config: { format: { type: 'json_schema', schema: request.schema } } });
      expect(sent.headers.get('x-api-key')).toBe('synthetic-key');
    }
    for (const stateful of ['tools', 'previous_response_id', 'conversation', 'container', 'cache_control', 'temperature']) expect(body).not.toHaveProperty(stateful);
  });
});

describe('model session', () => {
  const { pricing } = adapters.anthropic;
  const worstCase = worstCaseMicroUsd(pricing, { textBytes: request.system.length + request.text.length + JSON.stringify(request.schema).length, hasImage: false });
  const run = async (model: (() => Response)[], accept: (json: unknown) => unknown = (json) => json) => {
    const calls = stubUpstreams({ model });
    const session = openModelSession(await devEnv(), guard(), 'anthropic');
    const result = await session.call(request, accept).catch((error: { code: string }) => error.code);
    return { result, calls: calls.model, usage: session.usage(), billed: (await guard().spend('test')).billedMicroUsd };
  };

  it('settles the reservation to what was billed', async () => {
    expect(await run([() => anthropicReply(answer)])).toMatchObject({ result: answer, billed: 3_000, usage: { inputTokens: 1_000, outputTokens: 100, costUsd: 0.003 } });
  });

  it.each([
    ['server error', () => new Response('', { status: 500 }), worstCase],
    ['rate limit', () => new Response('', { status: 429 }), 0],
    ['truncated answer', truncated.anthropic, 3_000],
  ])('retries once after a %s', async (_, first, firstCost) => {
    expect(await run([first, () => anthropicReply(answer)])).toMatchObject({ result: answer, billed: firstCost + 3_000 });
  });

  it('asks again, more concisely, when an answer breaks a rule', async () => {
    const { result, calls } = await run([() => anthropicReply({ value: 0 }), () => anthropicReply(answer)], (json) => (json as typeof answer).value ? json : undefined);
    expect(result).toEqual(answer);
    expect(JSON.parse(calls[1].body)).toMatchObject({ system: expect.stringMatching(/^Rules\n\n.*concise/s) });
  });

  it.each([
    ['upstream', [() => new Response('', { status: 500 }), () => new Response('', { status: 503 })], 2 * worstCase],
    ['upstream', [() => new Response('', { status: 401 })], 0],
    ['invalidOutput', [truncated.anthropic, truncated.anthropic], 6_000],
    ['refusal', [refusals.anthropic], 3_000],
    // The bill is unknown, so the whole reservation stands.
    ['timeout', [timeout], worstCase],
  ] as [string, (() => Response)[], number][])('ends as %s', async (code, model, cost) => {
    const ended = await run(model);
    expect(ended).toMatchObject({ result: code, billed: cost });
    expect(ended.calls).toHaveLength(model.length);
    expect(ended.usage?.costUsd ?? 0).toBeCloseTo(cost / 1_000_000, 9);
  });

  it('refuses a call whose worst case would cross the cap, before calling anyone', async () => {
    await guard().reserve('test', 24_999_000, 25_000_000);
    expect(await run([])).toMatchObject({ result: 'capReached', calls: [], usage: null, billed: 24_999_000 });
  });

  it('stops at once when the kill switch turns on mid-request', async () => {
    await guard().setDisabled(true);
    expect(await run([])).toMatchObject({ result: 'disabled', calls: [] });
  });
});
