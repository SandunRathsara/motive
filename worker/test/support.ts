import { env as bindings } from 'cloudflare:workers';
import { vi } from 'vitest';
import { canonicalRequest, proxyHeaders, type CoachingRequest } from '../../lib/contracts/ai-proxy';
import { sha256Hex } from '../src/body';
import type { Env } from '../src/env';
import worker from '../src/index';

// Everything here is synthetic: generated keys, invented meals and invented health figures.

const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** WebCrypto signs r‖s; the iPhone and Node send DER. */
function toDer(raw: Uint8Array): Uint8Array {
  const integer = (part: Uint8Array): number[] => {
    let start = 0;
    while (start < part.length - 1 && part[start] === 0) start++;
    const value = [...part.subarray(start)];
    if (value[0] & 0x80) value.unshift(0);
    return [0x02, value.length, ...value];
  };
  const content = [...integer(raw.subarray(0, 32)), ...integer(raw.subarray(32))];
  return Uint8Array.from([0x30, content.length, ...content]);
}

export interface Device { publicKey: string; sign(text: string): Promise<string> }

export async function createDevice(): Promise<Device> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  return {
    publicKey: base64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey) as ArrayBuffer)),
    sign: async (text) => base64(toDer(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, utf8(text))))),
  };
}

let shared: Promise<Device> | undefined;
/** The enrolled device of every test that doesn't need a second key. */
export const device = (): Promise<Device> => shared ??= createDevice();

export const adminKey = 'synthetic-admin-key-0123456789abcdef';
export async function adminSign(text: string, secret = adminKey): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(text))));
}

export async function devEnv(overrides: Partial<Env> = {}): Promise<Env> {
  return {
    GUARD: bindings.GUARD, ENVIRONMENT: 'dev', PROVIDER: 'anthropic', CAP_USD: '25', SPEND_PERIOD: 'test',
    OPENAI_API_KEY: 'synthetic-openai-key', ANTHROPIC_API_KEY: 'synthetic-anthropic-key', FDC_API_KEY: 'synthetic-fdc-key',
    ENROLLED_PUBLIC_KEYS: (await device()).publicKey, ADMIN_KEY: adminKey, ...overrides,
  };
}
export const productionEnv = (overrides: Partial<Env> = {}): Promise<Env> =>
  devEnv({ ENVIRONMENT: 'production', CAP_USD: '10', SPEND_PERIOD: 'month', ...overrides });

export const guard = () => bindings.GUARD.getByName('guard');

export interface RequestOptions {
  method?: string;
  /** Objects are sent as JSON. */
  body?: object | string;
  /** Replaces the sent body only, so the signature and hash still describe `body`. */
  sentBody?: BodyInit;
  timestampMs?: number;
  nonce?: string;
  sign?: (text: string) => Promise<string>;
  /** Added last; null removes a header. */
  headers?: Record<string, string | null>;
}

export async function signedRequest(path: string, options: RequestOptions = {}): Promise<Request> {
  const body = options.body === undefined ? '' : typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
  const parts = {
    method, path, bodyHash: await sha256Hex(utf8(body)),
    timestamp: String(options.timestampMs ?? Date.now()), nonce: options.nonce ?? crypto.randomUUID().replaceAll('-', ''),
  };
  const headers = new Headers({
    [proxyHeaders.timestamp]: parts.timestamp, [proxyHeaders.nonce]: parts.nonce, [proxyHeaders.bodyHash]: parts.bodyHash,
    [proxyHeaders.signature]: await (options.sign ?? (await device()).sign)(canonicalRequest(parts)),
  });
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return new Request(`https://proxy.invalid${path}`, { method, headers, ...(method === 'GET' ? {} : { body: options.sentBody ?? body }) });
}

export interface Reply { status: number; headers: Headers; json: unknown }

export async function send(request: Request, env?: Env): Promise<Reply> {
  const response = await worker.fetch(request, env ?? await devEnv());
  return { status: response.status, headers: response.headers, json: await response.json() };
}
export const call = async (path: string, options?: RequestOptions, env?: Env): Promise<Reply> => send(await signedRequest(path, options), env);

export interface Billed { inputTokens?: number; outputTokens?: number }

export const anthropicReply = (answer: unknown, { inputTokens = 1_000, outputTokens = 100 }: Billed = {}, stopReason = 'end_turn'): Response => Response.json({
  stop_reason: stopReason, content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }],
  usage: { input_tokens: inputTokens, output_tokens: outputTokens },
});
export const openaiReply = (answer: unknown, { inputTokens = 1_000, outputTokens = 100 }: Billed = {}, status = 'completed'): Response => Response.json({
  status, output: [{ type: 'message', content: [{ type: 'output_text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] }],
  usage: { input_tokens: inputTokens, output_tokens: outputTokens },
});

interface FoodOptions { dataType?: string; brandOwner?: string; nutrients?: Record<string, number>; servingSizeUnit?: string; measures?: { disseminationText: string; gramWeight: number }[] }
/** One FDC search result, per 100 g. */
export const food = (fdcId: number, description: string, { dataType = 'Survey (FNDDS)', nutrients = { 208: 130, 203: 2.7, 205: 28, 204: 0.3 }, brandOwner, servingSizeUnit, measures }: FoodOptions = {}) => ({
  fdcId, description, dataType, publishedDate: '2024-10-31', brandOwner, servingSizeUnit, foodMeasures: measures,
  foodNutrients: Object.entries(nutrients).map(([nutrientNumber, value]) => ({ nutrientNumber, unitName: nutrientNumber === '208' ? 'KCAL' : 'G', value })),
});

export interface FoodQuery { query: string; dataType: string[]; pageSize: number }
export interface UpstreamCall { url: string; headers: Headers; body: string }
export interface Upstreams { model?: (() => Response)[]; fdc?: (query: FoodQuery) => object[] | Response }

/** Replaces every upstream. Model answers are used in order; one call too many fails the test. */
export function stubUpstreams({ model = [], fdc = () => [] }: Upstreams = {}): { model: UpstreamCall[]; fdc: UpstreamCall[] } {
  const calls: { model: UpstreamCall[]; fdc: UpstreamCall[] } = { model: [], fdc: [] };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit): Promise<Response> => {
    const made = { url, headers: new Headers(init.headers), body: String(init.body) };
    if (new URL(url).hostname === 'api.nal.usda.gov') {
      calls.fdc.push(made);
      const found = fdc(JSON.parse(made.body) as FoodQuery);
      return found instanceof Response ? found : Response.json({ foods: found });
    }
    calls.model.push(made);
    const answer = model[calls.model.length - 1];
    if (!answer) throw new Error('Unexpected model call');
    return answer();
  });
  return calls;
}

export function coachingRequest(overrides: Partial<CoachingRequest> = {}): CoachingRequest {
  const coverage = { known: 1, of: 1 };
  return {
    question: 'How is my week going?',
    turns: [],
    context: {
      asOf: '2026-12-20',
      units: { weight: 'kg', sleep: 'min', hrv: 'ms', restingHeartRate: 'bpm', energy: 'kcal', macros: 'g' },
      days: [{
        ref: 'e1', day: '2026-12-19', weightKg: 80, trendWeightKg: 80.2, sleepMin: 430, hrvMs: null, hrvBaselineMs: null, restingHrBpm: null, restingHrBaselineBpm: null,
        kcal: 2_100, proteinG: 140, carbsG: 210, fatG: 70, unknownFoodItems: 0, loggedDay: true, completedSessions: 1,
      }],
      coverage: { weight: coverage, sleep: coverage, hrv: coverage, restingHeartRate: coverage, loggedDays: coverage },
      plan: { ref: 'e2', goal: 'fatLoss', ratePresetPctPerWeek: 0.5, kcalTarget: 2_200, proteinFloorG: 130, weeklySessionTarget: 3, sessionsThisWeek: 1, ageYears: 35 },
      nutrition: null, food: [], training: [], planChange: null, unreadable: { sessions: 0, sets: 0 },
    },
    ...overrides,
  };
}
export const coachAnswer = { escalation: null, insufficientData: false, evidenceRefs: ['e1'], answer: 'You logged 2,100 kcal yesterday, close to your target. Next step: log dinner. Want more detail?' };
