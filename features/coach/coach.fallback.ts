import type { ExplainedPlanChange } from '@/features/plan';
import type { FallbackReason } from './coach.schemas';

/** Plain reasons (COACH-6). None carries a provider message. */
export const fallbackReasonText: Record<FallbackReason, string> = {
  timeout: 'The coach took too long to answer.',
  refusal: 'The coach declined to answer this question.',
  invalidAnswer: 'The coach’s answer didn’t match your data, so it isn’t shown.',
  capReached: 'This month’s AI limit is reached. It resets next month.',
  disabled: 'AI is switched off on Motive’s server.',
  notConfigured: 'AI Coach isn’t set up yet: no AI provider has been chosen.',
  notEnrolled: 'This iPhone isn’t enrolled with Motive’s AI server. Check AI proxy in Settings.',
  clockSkew: 'This iPhone’s clock is off. Set it automatically, then ask again.',
  tooLarge: 'There was too much to send for this question. Ask in a new conversation.',
  unavailable: 'The coach couldn’t be reached. Try again later.',
  offline: 'You went offline before the question was sent.',
  consentRequired: 'AI Coach is off, so the question wasn’t sent.',
  interrupted: 'The answer was stopped before it arrived. Ask again.',
  recordUnreadable: 'Motive couldn’t read the data this question needs. Your record hasn’t been changed.',
};

export type CoachFallback = { reasonText: string } & (
  | { kind: 'explanation'; change: ExplainedPlanChange }
  | { kind: 'insufficientData'; text: string });

/** COACH-6, PLAN-12: the deterministic explanation when the thread is about a Plan Change, otherwise "insufficient data". */
export function buildFallback(reason: FallbackReason, change: ExplainedPlanChange | null): CoachFallback {
  const reasonText = fallbackReasonText[reason];
  return change ? { kind: 'explanation', reasonText, change }
    : { kind: 'insufficientData', reasonText, text: 'Insufficient data: there is no checked answer to this question.' };
}
