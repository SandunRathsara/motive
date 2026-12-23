import { coachingRequestSchema, type CoachingContext } from '@/lib/contracts/ai-proxy';
import type { PlanChangeState } from '@/lib/contracts/plan-change';
import type { TextWarningSignId } from '@/lib/contracts/warning-signs';
import type { ExplainedPlanChange } from '@/features/plan';
import type { EscalationCardViewModel } from '@/features/safety';
import { formatNumber, formatSet } from '@/features/workouts';
import { dayKey, toIsoWithOffset } from '@/lib/utils/time';
import { slotLabels } from './coach.context';
import { formatDay } from './coach.days';
import { buildFallback } from './coach.fallback';
import type { Citation, CoachMessage, CoachThread, CoachThreadSummary, SendState } from './coach.schemas';
import type { BlockedReason, CoachAccess, CoachItemViewModel, CoachThreadRowViewModel, ExplainedChangeViewModel, LabelledRow, SentContextViewModel } from './coach.types';

const goalLabels = { fatLoss: 'Fat Loss', maintenance: 'Maintenance', muscleGain: 'Muscle Gain' } as const;
const changeStateText: Record<PlanChangeState, string> = {
  proposed: 'Waiting for your decision', applied: 'Applied', declined: 'Not now', superseded: 'Replaced', reverted: 'Reverted',
};

export const sourceKey = (citation: Pick<Citation, 'kind' | 'id'>) => `${citation.kind}:${citation.id}`;
export const explainedChange = ({ change, explanation }: ExplainedPlanChange): ExplainedChangeViewModel =>
  ({ number: change.number, stateText: changeStateText[change.state], explanation });

/** The pending Plan Change first, then the most recent others (COACH-3 without consent). */
export function recentChanges(changes: readonly ExplainedPlanChange[], limit = 4): ExplainedChangeViewModel[] {
  const newestFirst = [...changes].sort((a, b) => b.change.number - a.change.number);
  return [...newestFirst.filter(({ change }) => change.state === 'proposed'), ...newestFirst.filter(({ change }) => change.state !== 'proposed')]
    .slice(0, limit).map(explainedChange);
}

function questionStatus(state: SendState, sending: boolean): string | null {
  switch (state) {
    case 'sent': return null;
    case 'sending': return sending ? 'Sending…' : 'No answer arrived';
    case 'notSentMatched': case 'notSentFailed': return 'Not sent';
  }
}

/** Card actions this screen can carry out; a card the owner already overrode, or one in an earlier thread, only keeps its calls. */
export function usableCard(card: EscalationCardViewModel, canOverride: boolean, canClose: boolean): EscalationCardViewModel {
  return { ...card, actions: card.actions.filter(({ id }) => (id === 'notWhatIMeant' ? canOverride : id === 'close' ? canClose : true)) };
}

export function buildItems(input: {
  thread: CoachThread | null; messages: readonly CoachMessage[]; anchor: ExplainedPlanChange | null; access: CoachAccess;
  sending: boolean; readOnly: boolean; missingSources: ReadonlySet<string>;
  cardFor: (sign: TextWarningSignId, source: 'chatMatcher' | 'chatModel') => EscalationCardViewModel;
}): CoachItemViewModel[] {
  const { access, readOnly } = input;
  const lastId = input.messages.at(-1)?.id;
  // Only the newest question can be on its way; an older one was interrupted.
  const lastQuestionId = input.messages.filter((message) => message.kind === 'owner').at(-1)?.id;
  return input.messages.map((message): CoachItemViewModel => {
    switch (message.kind) {
      case 'owner': return { kind: 'question', id: message.id, text: message.text, statusText: questionStatus(message.sendState, input.sending && message.id === lastQuestionId) };
      case 'answer': return {
        kind: 'answer', id: message.id, text: message.text, insufficientData: message.insufficientData,
        citations: message.citations.map((citation) => ({
          key: sourceKey(citation), label: citation.label, available: !input.missingSources.has(sourceKey(citation)), citation,
        })),
      };
      case 'fallback': {
        const fallback = buildFallback(message.reason, input.anchor);
        return {
          kind: 'fallback', id: message.id, reasonText: fallback.reasonText,
          insufficientText: fallback.kind === 'insufficientData' ? fallback.text : null,
          change: fallback.kind === 'explanation' ? explainedChange(fallback.change) : null,
        };
      }
      case 'escalation': {
        const open = !readOnly && !message.overridden && message.id === lastId && input.thread?.closedByEscalation === true;
        const sendable = access.state === 'ready' || access.state === 'consentNeeded';
        const card = input.cardFor(message.sign, message.source);
        return {
          kind: 'escalation', id: message.id, card: usableCard(card, open && sendable, open),
          noteText: message.overridden ? 'You said this isn’t what you meant, so the message was sent.'
            : open && !sendable && access.reasonText ? `“That’s not what I meant” isn’t available now. ${access.reasonText}` : null,
        };
      }
    }
  });
}

/** A card the record couldn't store or read back still shows (SAFE-8); without its stored message there is nothing to override. */
export const heldCardItem = ({ card, saved }: { card: EscalationCardViewModel; saved: boolean }): CoachItemViewModel =>
  ({ kind: 'escalation', id: 'held', card: usableCard(card, false, true), noteText: saved ? null : 'This couldn’t be saved to your conversation.' });

/** Why nothing was sent. `committed` separates a lost answer from a question that never left. */
export function blockedText(reason: BlockedReason, committed: boolean): string {
  switch (reason) {
    case 'empty': return 'Write a question first.';
    case 'busy': return 'One question at a time. The coach is still answering.';
    case 'consentRequired': return 'AI Coach is off, so nothing was sent.';
    case 'offline': return 'You’re offline, so this wasn’t sent. Nothing is queued.';
    case 'safetyCheckFailed': return 'Motive couldn’t check this message, so it wasn’t sent. Try again.';
    case 'notSaved': return committed ? 'The answer couldn’t be saved. Ask again.' : 'Not saved, so nothing was sent. Try again.';
    case 'closed': return 'This conversation is closed. Start a new one.';
  }
}

export const skippedText = (count: number, noun: string) => (count === 0 ? null : `${count} ${noun}${count === 1 ? '' : 's'} couldn’t be read and ${count === 1 ? 'is' : 'are'} not shown.`);

/** "Tue 9 Dec at 07:05", device time. */
export function formatMoment(ms: number): string {
  const iso = toIsoWithOffset(ms);
  return `${formatDay(iso.slice(0, 10))} at ${iso.slice(11, 16)}`;
}

const shorten = (text: string, limit = 80) => (text.length <= limit ? text : `${text.slice(0, limit).trimEnd()}…`);
export const threadRow = (thread: CoachThreadSummary): CoachThreadRowViewModel => ({
  id: thread.id, title: thread.planChangeNumber === null ? shorten(thread.firstQuestion ?? 'Conversation') : `Plan Change #${thread.planChangeNumber}`,
  detail: [formatDay(dayKey(thread.createdAt)), ...(thread.closedByEscalation ? ['Ended with a safety card'] : [])].join(' · '),
});

const unknown = 'unknown';
const unit = (value: number | null, suffix: string) => (value === null ? unknown : `${formatNumber(value)} ${suffix}`);
const duration = (minutes: number | null) => (minutes === null ? unknown : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
const baseline = (value: number | null, usual: number | null, suffix: string) => `${unit(value, suffix)} (usual ${unit(usual, suffix)})`;

/** One day's values, labelled. A partial food total says so, and an unknown value is never 0. */
export function dayRows(day: Omit<CoachingContext['days'][number], 'ref'>): LabelledRow[] {
  const partial = day.unknownFoodItems > 0 ? `${day.unknownFoodItems} ${day.unknownFoodItems === 1 ? 'item' : 'items'} unknown` : undefined;
  const total = (value: number | null, suffix: string) => (partial && value !== null ? `≥ ${unit(value, suffix)}` : unit(value, suffix));
  const note = partial ? { note: partial } : {};
  return [
    { label: 'Weight', value: unit(day.weightKg, 'kg') }, { label: 'Trend Weight', value: unit(day.trendWeightKg, 'kg') },
    { label: 'Sleep', value: duration(day.sleepMin) }, { label: 'HRV', value: baseline(day.hrvMs, day.hrvBaselineMs, 'ms') },
    { label: 'Resting HR', value: baseline(day.restingHrBpm, day.restingHrBaselineBpm, 'bpm') },
    { label: 'Energy', value: total(day.kcal, 'kcal'), ...note }, { label: 'Protein', value: total(day.proteinG, 'g'), ...note },
    { label: 'Carbs', value: total(day.carbsG, 'g'), ...note }, { label: 'Fat', value: total(day.fatG, 'g'), ...note },
    { label: 'Logged Day', value: day.loggedDay === null ? unknown : day.loggedDay ? 'Yes' : 'No' },
    day.completedSessions === null ? { label: 'Completed sessions', value: unknown, note: 'a session couldn’t be read' }
      : { label: 'Completed sessions', value: String(day.completedSessions) },
  ];
}

export function changeRows(change: Pick<ExplainedChangeViewModel, 'explanation'>): LabelledRow[] {
  const { explanation } = change;
  return [
    { label: 'Before', value: explanation.beforeText }, { label: 'After', value: explanation.afterText }, { label: 'Why', value: explanation.why },
    ...explanation.evidence.map(({ label, value, context }) => ({ label, value, ...(context ? { note: 'Not used in the decision' } : {}) })),
    { label: 'Expected effect', value: explanation.effect }, { label: 'When', value: explanation.horizon },
    { label: 'How to reverse it', value: explanation.howToReverse },
  ];
}

export const planRows = (plan: Pick<CoachingContext['plan'], 'goal' | 'ratePresetPctPerWeek' | 'kcalTarget' | 'proteinFloorG' | 'weeklySessionTarget'>): LabelledRow[] => [
  { label: 'Goal', value: goalLabels[plan.goal] },
  ...(plan.ratePresetPctPerWeek === null ? [] : [{ label: 'Rate per week', value: `${plan.ratePresetPctPerWeek}%` }]),
  { label: 'kcal target', value: unit(plan.kcalTarget, 'kcal') }, { label: 'Protein floor', value: unit(plan.proteinFloorG, 'g') },
  { label: 'Weekly sessions', value: String(plan.weeklySessionTarget) },
];

export const nutritionRows = (nutrition: Omit<NonNullable<CoachingContext['nutrition']>, 'ref'>): LabelledRow[] => [
  { label: 'Expenditure Estimate', value: unit(nutrition.expenditureKcal, 'kcal'), ...(nutrition.insufficient ? { note: nutrition.insufficient } : {}) },
  { label: 'Adherence', value: nutrition.adherence ?? unknown }, { label: 'Last review', value: nutrition.lastReview ?? 'None yet' },
];

/** What the coach can see: read back from the exact serialized body, never from the inputs it was built from (COACH-4). */
export function sentContext(body: string, sentText: string): SentContextViewModel | null {
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return null; }
  const parsed = coachingRequestSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { question, turns, context } = parsed.data;
  const { coverage, unreadable } = context;
  const counts = ({ known, of }: { known: number; of: number }) => `${known} of ${of} days`;
  return {
    sentText, exactText: body,
    sections: [
      { title: 'Your question', rows: [{ label: 'Question', value: question }] },
      { title: 'Earlier messages in this conversation', rows: turns.map((turn) => ({ label: turn.role === 'owner' ? 'You' : 'Coach', value: turn.text })) },
      ...(context.planChange ? [{ title: `Plan Change #${context.planChange.number}`, rows: [
        { label: 'What changes', value: context.planChange.title }, { label: 'State', value: changeStateText[context.planChange.state] },
        ...changeRows({ explanation: { ...context.planChange, beforeText: context.planChange.before, afterText: context.planChange.after,
          evidence: context.planChange.evidence.map(({ label, value, notUsedInDecision }) => ({ label, value, context: notUsedInDecision })) } }),
      ] }] : []),
      { title: 'Your plan', rows: [
        ...planRows(context.plan), { label: 'Sessions this week', value: context.plan.sessionsThisWeek === null ? unknown : String(context.plan.sessionsThisWeek) }, { label: 'Age', value: unit(context.plan.ageYears, 'years') },
      ] },
      ...(context.nutrition ? [{ title: 'Nutrition', rows: nutritionRows(context.nutrition) }] : []),
      { title: 'How much is known', rows: [
        { label: 'Weight', value: counts(coverage.weight) }, { label: 'Sleep', value: counts(coverage.sleep) }, { label: 'HRV', value: counts(coverage.hrv) },
        { label: 'Resting HR', value: counts(coverage.restingHeartRate) }, { label: 'Logged Days', value: counts(coverage.loggedDays) },
        ...(unreadable.sessions ? [{ label: 'Sessions that couldn’t be read', value: `${unreadable.sessions} in the last 28 days` }] : []),
        ...(unreadable.sets ? [{ label: 'Sets that couldn’t be read', value: `${unreadable.sets} in the last 7 days` }] : []),
      ] },
      { title: 'Daily figures', rows: [...context.days].reverse().map((day) => ({
        label: formatDay(day.day), value: dayRows(day).map(({ label, value, note }) => `${label} ${value}${note ? ` (${note})` : ''}`).join(' · '),
      })) },
      { title: 'Food from the last 7 days', rows: context.food.map((item) => ({
        label: `${item.name} · ${item.portion}`, value: `${unit(item.kcal, 'kcal')} · ${unit(item.proteinG, 'g')} protein · ${unit(item.carbsG, 'g')} carbs · ${unit(item.fatG, 'g')} fat`,
        note: `${slotLabels[item.mealSlot]}, ${formatDay(item.day)}`,
      })) },
      { title: 'Sets from the last 7 days', rows: context.training.map((entry) => ({
        label: entry.exercise, value: entry.sets.map((set) => `${formatSet(set.loadKg, set.reps)}${set.type === 'warmup' ? ' warmup' : ''}`).join(', ') || 'No sets',
        note: `${entry.session}, ${formatDay(entry.day)}${entry.deload ? ', Deload' : ''}`,
      })) },
    ].filter((section) => section.rows.length > 0),
  };
}
