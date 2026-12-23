import { coachingRequestSchema, ProxyError, type CoachingRequest, type CoachingResponse, type CoachingService } from '@/lib/contracts/ai-proxy';

/**
 * Verification variant only (D5). Deterministic answers built from the request's own figures, so Maestro can walk every
 * outcome without a network. Trigger words choose the unhappy paths; the validator treats the result like any other.
 */
function respond({ question, context }: CoachingRequest): CoachingResponse {
  const text = question.toLowerCase();
  const reply = (answer: string, evidenceRefs: string[], extra: Partial<CoachingResponse> = {}): CoachingResponse =>
    ({ answer, evidenceRefs, insufficientData: false, escalation: null, ...extra });
  if (text.includes('scripted timeout')) throw new ProxyError('timeout');
  if (text.includes('scripted cap')) throw new ProxyError('capReached');
  if (text.includes('scripted invalid')) return reply('Aim for 9,999 kcal instead.', [context.plan.ref]);
  if (text.includes('scripted escalation')) return reply('This must never be shown.', [], { escalation: 'medicalQuestion' });
  if (text.includes('scripted insufficient')) return reply('There isn’t enough data to answer that yet. Next step: keep logging this week.', [context.plan.ref], { insufficientData: true });
  const { plan, planChange } = context;
  if (planChange) {
    return reply(`Plan Change #${planChange.number}: ${planChange.title}. It moves from ${planChange.before} to ${planChange.after}. Next step: read the evidence below. Want more detail on one figure?`, [planChange.ref]);
  }
  const unread = context.unreadable.sessions + context.unreadable.sets > 0 ? ' Some training entries couldn’t be read.' : '';
  const session = context.training.at(-1), meal = context.food.at(-1), today = context.days.at(-1);
  return reply(
    `Your plan is ${plan.weeklySessionTarget} sessions per week at ${plan.kcalTarget} kcal.${unread} Next step: open what I used. Want to go deeper on training or food?`,
    [plan.ref, session?.ref, meal?.ref, today?.ref].filter((ref) => ref !== undefined),
  );
}

export const scriptedCoaching: CoachingService = {
  async ask(body, options) {
    const request = coachingRequestSchema.parse(JSON.parse(body));
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (options?.signal?.aborted) throw new ProxyError('cancelled');
    return respond(request);
  },
};
