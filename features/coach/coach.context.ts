import type { ConfirmedFoodItem, DayIntake, MealSlot } from '@/lib/contracts/day-intake';
import {
  coachingRequestSchema, proxyLimits, type CoachingContext, type CoachingRequest, type CoachingTurn, type NutrientKey,
} from '@/lib/contracts/ai-proxy';
import type { HealthCoachingContext, HealthContextValue } from '@/features/health';
import type { NutritionCoachingContext } from '@/features/nutrition';
import type { ExplainedPlanChange, PlanState } from '@/features/plan';
import { formatDay, shiftDay } from './coach.days';
import type { Citation, CoachMessage } from './coach.schemas';

/** A read-only view over the other features' public contracts. Local ids stay in here and in the ref map. */
export interface CoachSnapshot {
  /** Today's day key. */
  asOf: string;
  health: HealthCoachingContext;
  intakes: readonly DayIntake[];
  foodItems: readonly ConfirmedFoodItem[];
  nutrition: NutritionCoachingContext;
  sessions: readonly CoachSession[];
  /** Day keys, one per completed session, then one per completed session or set that can't be read. */
  completedSessionDays: readonly string[];
  unreadableSessionDays: readonly string[];
  unreadableSetDays: readonly string[];
  /** null = unknown: a completed session of this training week can't be read. */
  sessionsThisWeek: number | null;
  plan: { versionNumber: number; state: Pick<PlanState, 'goal' | 'ratePreset' | 'kcalTarget' | 'proteinFloorG' | 'weeklySessionTarget'> };
  ageYears: number | null;
  planChange: ExplainedPlanChange | null;
}
export interface CoachSession {
  id: string; day: string; templateName: string; deload: boolean;
  exercises: readonly { name: string; sets: readonly { type: 'working' | 'warmup'; loadKg: number | null; reps: number }[] }[];
}

export type EvidenceRefs = ReadonlyMap<string, Citation>;
export type AssembledRequest =
  | { ok: true; request: CoachingRequest; /** The exact bytes sent and shown. */ body: string; refs: EvidenceRefs }
  | { ok: false; reason: 'tooLarge' };

export const slotLabels: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

const round = (value: number, decimals = 0) => Math.round(value * 10 ** decimals) / 10 ** decimals;
const rounded = (value: number | null, decimals = 0) => (value === null ? null : round(value, decimals));
const known = (value: HealthContextValue, decimals = 0) => (value.known ? round(value.value, decimals) : null);

type CoachingDay = CoachingContext['days'][number];
/** One day as sent and as shown on a citation. Unknown stays null: no entries is not 0 kcal, nor is a day of unmatched items. */
export function coachingDay(day: string, input: Pick<CoachSnapshot, 'health' | 'intakes' | 'completedSessionDays' | 'unreadableSessionDays'> & { loggedDays: NutritionCoachingContext['loggedDays'] }): Omit<CoachingDay, 'ref'> {
  const health = input.health.days.find((entry) => entry.day === day);
  const intake = input.intakes.find((entry) => entry.day === day);
  const total = (key: NutrientKey) => {
    if (!intake || intake.entryCount === 0) return null;
    const { known: sum, unknownCount } = intake.totals[key];
    return sum === 0 && unknownCount > 0 ? null : round(sum);
  };
  return {
    day,
    weightKg: health ? known(health.weight, 1) : null, trendWeightKg: health ? known(health.trendWeight, 1) : null,
    sleepMin: health ? known(health.sleep) : null,
    hrvMs: health ? known(health.hrv.value) : null, hrvBaselineMs: health ? known(health.hrv.baseline) : null,
    restingHrBpm: health ? known(health.restingHeartRate.value) : null, restingHrBaselineBpm: health ? known(health.restingHeartRate.baseline) : null,
    kcal: total('kcal'), proteinG: total('proteinG'), carbsG: total('carbsG'), fatG: total('fatG'),
    unknownFoodItems: intake ? Math.max(...Object.values(intake.totals).map((entry) => entry.unknownCount)) : 0,
    loggedDay: intake && intake.pendingDraftCount > 0 ? null : input.loggedDays.find((entry) => entry.day === day)?.logged ?? null,
    completedSessions: input.unreadableSessionDays.includes(day) ? null : input.completedSessionDays.filter((entry) => entry === day).length,
  };
}

/**
 * D1: one message is one turn. Only questions the model received and answers that passed validation count, so
 * unsent and matched messages, fallbacks, escalations and other threads never reach a request (SAFE-8).
 */
export function buildTurns(messages: readonly CoachMessage[], questionId: string): { turns: CoachingTurn[]; cited: Citation[] } {
  const included = messages
    .filter((message) => message.id !== questionId && ((message.kind === 'owner' && message.sendState === 'sent') || message.kind === 'answer'))
    .sort((a, b) => a.position - b.position).slice(-proxyLimits.coachTurns);
  return {
    turns: included.map((message) => ({ role: message.kind === 'owner' ? 'owner' as const : 'coach' as const, text: message.text })),
    cited: included.flatMap((message) => (message.kind === 'answer' ? message.citations : [])),
  };
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;
const sourceKey = (citation: Citation) => `${citation.kind}:${citation.id}`;

/**
 * Pure: builds exactly what AI-1 lists and nothing else. The windows are enforced here, whatever the readers returned.
 * Over 32 KB it drops uncited food line items, then uncited sets, oldest first; aggregates, the Plan Change and turns are never trimmed (D3).
 */
export function assembleRequest(input: {
  snapshot: CoachSnapshot; question: string; turns: readonly CoachingTurn[]; cited?: readonly Citation[]; maxBytes?: number;
}): AssembledRequest {
  const { snapshot, maxBytes = proxyLimits.textBodyBytes } = input;
  const refs = new Map<string, Citation>();
  const ref = (citation: Citation) => { const id = `e${refs.size + 1}`; refs.set(id, citation); return id; };
  const firstDay = shiftDay(snapshot.asOf, -27), firstItemDay = shiftDay(snapshot.asOf, -6);
  const recent = (day: string) => day >= firstItemDay && day <= snapshot.asOf;

  const days = Array.from({ length: 28 }, (_, index) => shiftDay(firstDay, index)).map((day) => ({
    ref: ref({ kind: 'day', id: day, label: formatDay(day), day }),
    ...coachingDay(day, { ...snapshot, loggedDays: snapshot.nutrition.loggedDays }),
  }));
  const covered = (isKnown: (day: CoachingDay) => boolean) => ({ known: days.filter(isKnown).length, of: days.length });
  const { state } = snapshot.plan;
  const plan = {
    ref: ref({ kind: 'plan', id: String(snapshot.plan.versionNumber), label: `Plan v${snapshot.plan.versionNumber}`, day: null }),
    goal: state.goal, ratePresetPctPerWeek: state.ratePreset, kcalTarget: state.kcalTarget, proteinFloorG: state.proteinFloorG,
    weeklySessionTarget: state.weeklySessionTarget, sessionsThisWeek: snapshot.sessionsThisWeek, ageYears: snapshot.ageYears,
  };
  const nutrition = {
    ref: ref({ kind: 'nutrition', id: snapshot.asOf, label: 'Nutrition review', day: snapshot.asOf }),
    expenditureKcal: rounded(snapshot.nutrition.expenditureKcal), insufficient: snapshot.nutrition.insufficient,
    adherence: snapshot.nutrition.adherence, lastReview: snapshot.nutrition.lastReview,
  };
  const change = snapshot.planChange;
  const planChange = change && {
    ref: ref({ kind: 'planChange', id: String(change.change.number), label: `Plan Change #${change.change.number}`, day: null }),
    number: change.change.number, kind: change.change.kind, state: change.change.state,
    title: change.explanation.title, before: change.explanation.beforeText, after: change.explanation.afterText,
    why: change.explanation.why, effect: change.explanation.effect, horizon: change.explanation.horizon, howToReverse: change.explanation.howToReverse,
    evidence: change.explanation.evidence.map(({ label, value, context }) => ({ label, value, notUsedInDecision: context === true })),
  };
  const byDay = <T extends { day: string }>(a: T, b: T) => a.day.localeCompare(b.day);
  let food = snapshot.foodItems.filter((item) => recent(item.day)).sort(byDay).map((item) => ({
    ref: ref({ kind: 'meal', id: item.itemId, label: `${item.name} · ${slotLabels[item.mealSlot]}`, day: item.day }),
    day: item.day, mealSlot: item.mealSlot, name: item.name, portion: item.portionText,
    kcal: rounded(item.nutrients.kcal), proteinG: rounded(item.nutrients.proteinG), carbsG: rounded(item.nutrients.carbsG), fatG: rounded(item.nutrients.fatG),
  }));
  let training = snapshot.sessions.filter((session) => recent(session.day)).sort(byDay).flatMap((session) => session.exercises.map((exercise) => ({
    ref: ref({ kind: 'session', id: session.id, label: `${session.templateName} · ${formatDay(session.day)}`, day: session.day }),
    day: session.day, session: session.templateName, deload: session.deload, exercise: exercise.name,
    sets: exercise.sets.map(({ type, loadKg, reps }) => ({ type, loadKg, reps })),
  })));

  const unreadable = {
    sessions: snapshot.unreadableSessionDays.filter((day) => day >= firstDay && day <= snapshot.asOf).length,
    sets: snapshot.unreadableSetDays.filter(recent).length,
  };

  const cited = new Set((input.cited ?? []).map(sourceKey));
  const isUncited = (item: { ref: string }) => !cited.has(sourceKey(refs.get(item.ref)!));
  for (;;) {
    const request: CoachingRequest = {
      question: input.question, turns: [...input.turns],
      context: {
        asOf: snapshot.asOf,
        units: { weight: 'kg', sleep: 'min', hrv: 'ms', restingHeartRate: 'bpm', energy: 'kcal', macros: 'g' },
        days,
        coverage: {
          weight: covered((day) => day.weightKg !== null), sleep: covered((day) => day.sleepMin !== null), hrv: covered((day) => day.hrvMs !== null),
          restingHeartRate: covered((day) => day.restingHrBpm !== null), loggedDays: covered((day) => day.loggedDay === true),
        },
        plan, nutrition, food, training, planChange, unreadable,
      },
    };
    const body = JSON.stringify(coachingRequestSchema.parse(request));
    if (utf8Bytes(body) <= maxBytes) return { ok: true, request, body, refs };
    const oldestFood = food.findIndex(isUncited);
    if (oldestFood >= 0) { refs.delete(food[oldestFood].ref); food = food.filter((_, index) => index !== oldestFood); continue; }
    const oldestSets = training.findIndex(isUncited);
    if (oldestSets < 0) return { ok: false, reason: 'tooLarge' };
    refs.delete(training[oldestSets].ref);
    training = training.filter((_, index) => index !== oldestSets);
  }
}
