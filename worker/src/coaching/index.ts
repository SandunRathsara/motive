import { coachingRequestSchema, coachingResponseSchema, type CoachingContext, type CoachingRequest, type CoachingResponse } from '../../../lib/contracts/ai-proxy';
import { textWarningSignIds, type TextWarningSignId } from '../../../lib/contracts/warning-signs';
import { WorkerError } from '../errors';
import type { ModelSession } from '../providers/structured-call';
import { coachOutputSchema, coachSystemPrompt } from './prompt';

/** Strict: a field AI-1 never sends, such as a UUID, a name or a birth date, rejects the whole request. */
export function parseCoachingRequest(json: unknown): CoachingRequest {
  const parsed = coachingRequestSchema.safeParse(json);
  if (!parsed.success) throw new WorkerError('invalidRequest');
  return parsed.data;
}

function refsIn({ days, plan, nutrition, food, training, planChange }: CoachingContext): Set<string> {
  return new Set([plan, ...days, ...food, ...training, ...(nutrition ? [nutrition] : []), ...(planChange ? [planChange] : [])].map(({ ref }) => ref));
}

/** Read on its own first: a flaw elsewhere in the answer, or an id in other capitals, must not lose a Warning Sign. */
function escalationIn(json: unknown): TextWarningSignId | undefined {
  const { escalation } = (json ?? {}) as { escalation?: unknown };
  return typeof escalation === 'string' ? textWarningSignIds.find((id) => id.toLowerCase() === escalation.toLowerCase()) : undefined;
}

/** Undefined unless the answer follows the fixed schema and cites only evidence that this request carried. */
export function acceptCoaching(context: CoachingContext): (json: unknown) => CoachingResponse | undefined {
  const refs = refsIn(context);
  return (json) => {
    const escalation = escalationIn(json);
    // SAFE-3: an escalation discards the generated answer.
    if (escalation) return { answer: '', evidenceRefs: [], insufficientData: false, escalation };
    const parsed = coachingResponseSchema.safeParse(json);
    if (!parsed.success) return undefined;
    const { answer, evidenceRefs } = parsed.data;
    if (!answer.trim() || evidenceRefs.some((ref) => !refs.has(ref))) return undefined;
    return { ...parsed.data, evidenceRefs: [...new Set(evidenceRefs)] };
  };
}

/** Every prompt and schema of this route, for the dev-only prompt hash. */
export const coachingPrompts: readonly object[] = [{ system: coachSystemPrompt, schema: coachOutputSchema }];

export const coach = (request: CoachingRequest, model: ModelSession): Promise<CoachingResponse> => model.call({
  name: 'coach_answer', system: coachSystemPrompt, text: JSON.stringify(request), schema: coachOutputSchema,
}, acceptCoaching(request.context));
