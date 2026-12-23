import { coachingResponseSchema, type CoachingContext } from '@/lib/contracts/ai-proxy';
import type { TextWarningSignId } from '@/lib/contracts/warning-signs';
import type { EvidenceRefs } from './coach.context';
import { contradictsContext } from './coach.numbers';
import type { Citation } from './coach.schemas';

/** D4: the prompt aims for about 80 words; past 120 the answer is not shown. */
export const maxAnswerWords = 120;
const maxAnswerCharacters = 2_000;

export type ValidatedResponse =
  | { kind: 'answer'; text: string; citations: Citation[]; insufficientData: boolean }
  | { kind: 'escalation'; sign: TextWarningSignId }
  | { kind: 'fallback'; reason: 'invalidAnswer' };

const rejected: ValidatedResponse = { kind: 'fallback', reason: 'invalidAnswer' };

/** Pure and all-or-nothing: schema, then escalation (which discards the answer), refs, length and numbers. */
export function validateResponse(raw: unknown, sent: { context: CoachingContext; refs: EvidenceRefs }): ValidatedResponse {
  const parsed = coachingResponseSchema.safeParse(raw);
  if (!parsed.success) return rejected;
  const { escalation, evidenceRefs, insufficientData } = parsed.data;
  if (escalation !== null) return { kind: 'escalation', sign: escalation };
  const text = parsed.data.answer.trim();
  const citations = new Map<string, Citation>();
  for (const ref of evidenceRefs) {
    const citation = sent.refs.get(ref);
    if (!citation) return rejected;
    citations.set(`${citation.kind}:${citation.id}`, citation);
  }
  if (!text || text.length > maxAnswerCharacters || text.split(/\s+/).length > maxAnswerWords) return rejected;
  if (contradictsContext(text, sent.context)) return rejected;
  return { kind: 'answer', text, citations: [...citations.values()], insufficientData };
}
