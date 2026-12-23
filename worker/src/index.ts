import { connectionCheckSchema, proxyLimits, proxyPaths, workerErrorSchema } from '../../lib/contracts/ai-proxy';
import { adminPath, runAdmin } from './admin';
import { checkAdminSignature, checkDeclaredLength, checkDeviceSignature, checkTimestamp, readSignedHeaders } from './auth';
import { parseJsonBody, readBody, sha256Hex } from './body';
import { coach, coachingPrompts, parseCoachingRequest } from './coaching';
import { worstCaseMicroUsd } from './cost';
import { budgetFor, devHeaders, isDev, selectProvider, type Env } from './env';
import { WorkerError } from './errors';
import type { ProxyGuard } from './guard';
import { adapters, openModelSession, secondTry, type ModelSession } from './providers/structured-call';
import { parseRecognitionRequest, recognitionPrompts, recognize } from './recognition';

export { ProxyGuard } from './guard';

interface Call {
  request: Request;
  env: Env;
  guard: DurableObjectStub<ProxyGuard>;
  /** The verified body. */
  body: Uint8Array;
  /** Opens the one model session of this request, so its billed usage can be reported on dev even when it fails. */
  model(): ModelSession;
}
interface Route { method: 'GET' | 'POST'; maxBodyBytes: number; admin?: true; prompts?: readonly object[]; run(call: Call): Promise<object> }

async function check({ request, env, guard }: Call): Promise<object> {
  const now = Date.now();
  const { capMicroUsd, period } = budgetFor(env, now);
  // Reached as soon as not even the smallest call would be allowed.
  const smallestCall = worstCaseMicroUsd(adapters[selectProvider(request, env)].pricing, { textBytes: 0, hasImage: false });
  if ((await guard.spend(period)).billedMicroUsd + smallestCall > capMicroUsd) throw new WorkerError('capReached');
  return connectionCheckSchema.parse({ status: 'enrolled', serverTimeMs: now });
}

const routes: Record<string, Route> = {
  [proxyPaths.check]: { method: 'GET', maxBodyBytes: 0, run: check },
  [proxyPaths.recognition]: {
    method: 'POST', maxBodyBytes: proxyLimits.imageBodyBytes, prompts: recognitionPrompts,
    run: async ({ body, env, model }) => {
      const request = parseRecognitionRequest(parseJsonBody(body), body.byteLength);
      return recognize(request, model(), env.FDC_API_KEY);
    },
  },
  [proxyPaths.coaching]: {
    method: 'POST', maxBodyBytes: proxyLimits.textBodyBytes, prompts: coachingPrompts,
    run: async ({ body, model }) => coach(parseCoachingRequest(parseJsonBody(body)), model()),
  },
  [adminPath]: { method: 'POST', maxBodyBytes: 1_024, admin: true, run: ({ body, env, guard }) => runAdmin(parseJsonBody(body), env, guard) },
};

const json = (payload: object, status: number, headers: Record<string, string> = {}): Response =>
  Response.json(payload, { status, headers: { 'cache-control': 'no-store', ...headers } });

/** AI-1's order: kill switch, timestamp, declared length, signature, nonce. Only then is the body read and its hash compared. */
async function authenticate(request: Request, path: string, route: Route, env: Env, guard: DurableObjectStub<ProxyGuard>): Promise<Uint8Array> {
  // The admin route has to work while the switch is on, or nothing could turn it off.
  if (!route.admin && await guard.isDisabled()) throw new WorkerError('disabled');
  const timestampMs = checkTimestamp(request, Date.now());
  checkDeclaredLength(request, route.maxBodyBytes);
  const headers = readSignedHeaders(request, timestampMs);
  await (route.admin ? checkAdminSignature : checkDeviceSignature)(request, path, headers, env);
  // Kept until the timestamp can't pass again, plus a minute for clocks that differ between machines.
  if (!await guard.claimNonce(headers.nonce, headers.timestampMs + 2 * proxyLimits.clockSkewMs)) throw new WorkerError('unauthorized');
  const body = await readBody(request, route.maxBodyBytes);
  if (await sha256Hex(body) !== headers.bodyHash) throw new WorkerError('unauthorized');
  return body;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let session: ModelSession | undefined;
    let route: Route | undefined;
    const usageHeader = async (): Promise<Record<string, string>> => {
      const usage = isDev(env) ? session?.usage() : null;
      if (!usage) return {};
      // Lets the harness refuse to mix answers from before and after a prompt or schema change.
      const promptHash = await sha256Hex(new TextEncoder().encode(JSON.stringify([route?.prompts, secondTry])));
      return { [devHeaders.usage]: JSON.stringify({ ...usage, promptHash }) };
    };
    try {
      const path = new URL(request.url).pathname;
      route = Object.hasOwn(routes, path) ? routes[path] : undefined;
      if (!route || route.method !== request.method) throw new WorkerError('invalidRequest');
      const guard = env.GUARD.getByName('guard');
      const body = await authenticate(request, path, route, env, guard);
      const model = () => session ??= openModelSession(env, guard, selectProvider(request, env));
      return json(await route.run({ request, env, guard, body, model }), 200, await usageHeader());
    } catch (error) {
      // Nothing is rethrown: an uncaught exception would reach Cloudflare's own error reporting with its message.
      const failure = error instanceof WorkerError ? error : new WorkerError('upstream');
      const payload = workerErrorSchema.parse({ error: failure.code, ...(failure.serverTimeMs === undefined ? {} : { serverTimeMs: failure.serverTimeMs }) });
      return json(payload, failure.status, await usageHeader());
    }
  },
} satisfies ExportedHandler<Env>;
