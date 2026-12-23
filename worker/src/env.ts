import { proxyLimits } from '../../lib/contracts/ai-proxy';
import type { ProxyGuard } from './guard';
import { WorkerError } from './errors';

export interface Env {
  GUARD: DurableObjectNamespace<ProxyGuard>;
  /** Anything but `dev` is treated as production. */
  ENVIRONMENT: string;
  PROVIDER: string;
  CAP_USD: string;
  SPEND_PERIOD: string;
  OPENAI_API_KEY: string;
  ANTHROPIC_API_KEY: string;
  FDC_API_KEY: string;
  /** Base64 SPKI DER P-256 keys, separated by whitespace or commas. Exactly one in production. */
  ENROLLED_PUBLIC_KEYS: string;
  ADMIN_KEY: string;
}

export const providerIds = ['openai', 'anthropic'] as const;
export type ProviderId = typeof providerIds[number];

/** Harness-only, on dev: choose the provider, and read back what the request was billed. */
export const devHeaders = { provider: 'x-motive-provider', usage: 'x-motive-usage' } as const;

/** FR-1: the one-off benchmark budget. */
const devCapUsd = 25;

export const isDev = (env: Env): boolean => env.ENVIRONMENT === 'dev';

const asProvider = (value: string): ProviderId | undefined => providerIds.find((id) => id === value);

/** The override header is ignored everywhere but dev. No configured provider means the model endpoints stay off. */
export function selectProvider(request: Request, env: Env): ProviderId {
  const override = isDev(env) ? request.headers.get(devHeaders.provider) : null;
  if (override !== null) {
    const chosen = asProvider(override);
    if (!chosen) throw new WorkerError('invalidRequest');
    return chosen;
  }
  const configured = asProvider(env.PROVIDER);
  if (!configured) throw new WorkerError('disabled');
  return configured;
}

export interface Budget { capMicroUsd: number; period: string }

/** A cap can be lowered in configuration but never raised past the decision record. An unreadable cap allows nothing. */
export function budgetFor(env: Env, nowMs: number): Budget {
  const configured = Number(env.CAP_USD);
  const ceiling = isDev(env) ? devCapUsd : proxyLimits.monthlyCapUsd;
  const capUsd = configured > 0 ? Math.min(configured, ceiling) : 0;
  const monthly = !isDev(env) || env.SPEND_PERIOD === 'month';
  return { capMicroUsd: Math.floor(capUsd * 1_000_000), period: monthly ? new Date(nowMs).toISOString().slice(0, 7) : env.SPEND_PERIOD };
}
