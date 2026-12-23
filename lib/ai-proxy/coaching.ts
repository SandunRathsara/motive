import {
  coachingRequestSchema, coachingResponseSchema, ProxyError, proxyLimits, proxyPaths,
  type CoachingContext, type CoachingService,
} from '@/lib/contracts/ai-proxy';
import { storedJsonSchema } from '@/lib/contracts/stored-json';
import type { ProxyTransport } from './transport';

/** Room for the Worker's 30 s upstream limit and its one retry. */
export const coachingTimeoutMs = proxyLimits.upstreamTimeoutMs * (1 + proxyLimits.retries) + 10_000;

const evidenceRefs = ({ days, food, training, plan, nutrition, planChange }: CoachingContext): Set<string> =>
  new Set([...days, ...food, ...training, plan, ...(nutrition ? [nutrition] : []), ...(planChange ? [planChange] : [])].map(({ ref }) => ref));

export function createProxyCoachingService(transport: Pick<ProxyTransport, 'send'>): CoachingService {
  return {
    async ask(body, { signal } = {}) {
      // Strict: a field AI-1 never sends stops here, before the Worker's own check.
      const request = storedJsonSchema.pipe(coachingRequestSchema).safeParse(body);
      if (!request.success) throw new ProxyError('invalidRequest');
      const response = coachingResponseSchema.safeParse(await transport.send({
        use: 'aiCoach', path: proxyPaths.coaching, body, maxBytes: proxyLimits.textBodyBytes, timeoutMs: coachingTimeoutMs, signal,
      }));
      if (!response.success) throw new ProxyError('invalidOutput');
      // An escalation discards the answer, so a bad citation must never discard the escalation.
      const refs = evidenceRefs(request.data.context);
      if (!response.data.escalation && response.data.evidenceRefs.some((ref) => !refs.has(ref))) throw new ProxyError('invalidOutput');
      return response.data;
    },
  };
}
