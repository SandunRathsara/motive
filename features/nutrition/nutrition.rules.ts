import type { DayIntake, DayRange } from '@/lib/contracts/day-intake';
import { calculateDailyEnergyOffset, calculateProteinFloor, clampCalorieTarget, proteinFactorGPerKg } from './nutrition.utils';
import type { CalorieFloor, Goal, GoalSelection } from './nutrition.types';

/**
 * Deterministic NUT rules (NUT-5 to NUT-11). Pure: no I/O, no clock. Days are `YYYY-MM-DD` keys under the
 * 04:00 boundary, weights are kg, energy is kcal. Outcomes are codes; text lives in the view models.
 */
const DAY_MS = 86_400_000;
const kcalPerKg = 7700;
/** Absorbs binary rounding so an exact boundary (−1.0%, ±0.1%, 3 kg) lands on its documented side. */
const epsilon = 1e-9;

export const reviewRules = {
  windowDays: 21, loggedDays: 14, weighIns: 8, edgeDays: 7, edgeWeighIns: 2,
  cadenceDays: 7, firstReviewDay: 14,
  roundingKcal: 50, deadbandKcal: 100, capKcal: 250, guardrailStepKcal: 100,
  maintenanceBandPct: 0.1, fastestLossPct: -1, fastestGainPct: 0.5, gainTolerancePct: 0.1,
  underFloorDays: 7, proteinMoveKg: 3,
} as const;

export const shiftDay = (day: string, amount: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
/** Closed days only: today is never in the window. */
export const reviewWindow = (today: string): DayRange => ({ from: shiftDay(today, -reviewRules.windowDays), to: shiftDay(today, -1) });

// ── Logged Days (NUT-5) ───────────────────────────────────────────────────────
export const loggedDayMarks = ['notFullyLogged', 'confirmedComplete'] as const;
export type LoggedDayMarkValue = typeof loggedDayMarks[number];
export const excludedDayStatuses = ['noEntries', 'notFullyLogged', 'pendingReview', 'unknownKcal', 'probablyIncomplete'] as const;
export type ExcludedDayStatus = typeof excludedDayStatuses[number];
export type DayStatus = 'logged' | ExcludedDayStatus;
/** `reasons` is empty for a Logged Day; otherwise its first entry is the status. */
export interface ClassifiedDay { day: string; status: DayStatus; reasons: readonly ExcludedDayStatus[]; kcal: number }

/**
 * Every reason a day is left out: clearing one must not hide the next. The mark, a pending draft and an unknown kcal
 * can hold together. An empty or light day is only a reason by itself, since each of those already explains low intake.
 * Confirming a day complete only answers the 50% check: it never overrides a pending draft or an unknown kcal.
 */
export function classifyDay(intake: DayIntake, mark: LoggedDayMarkValue | null, targetKcal: number): Pick<ClassifiedDay, 'status' | 'reasons'> {
  const reasons: ExcludedDayStatus[] = [];
  if (mark === 'notFullyLogged') reasons.push('notFullyLogged');
  if (intake.pendingDraftCount > 0) reasons.push('pendingReview');
  if (intake.totals.kcal.unknownCount > 0) reasons.push('unknownKcal');
  if (!reasons.length && intake.entryCount === 0) reasons.push('noEntries');
  if (!reasons.length && mark !== 'confirmedComplete' && intake.totals.kcal.known < targetKcal / 2) reasons.push('probablyIncomplete');
  return { status: reasons[0] ?? 'logged', reasons };
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

// ── Expenditure Estimate (NUT-6) ──────────────────────────────────────────────
export interface WeighIn { day: string; kg: number }
export interface WindowEvidence {
  window: DayRange;
  loggedDays: number;
  weighIns: number;
  firstWeekWeighIns: number;
  lastWeekWeighIns: number;
  /** Days per reason. A day with two reasons is in both, so these can add up to more than the days left out. */
  excluded: Record<ExcludedDayStatus, number>;
}
export type ExpenditureEstimate = WindowEvidence & (
  | { status: 'known'; rawKcal: number; meanIntakeKcal: number; slopeKgPerWeek: number; slopePctPerWeek: number }
  | { status: 'insufficient' }
);
export interface Shortfall { item: 'loggedDays' | 'weighIns' | 'firstWeekWeighIns' | 'lastWeekWeighIns'; have: number; need: number }

/** Empty when the minimum evidence is met. */
export function evidenceShortfall(evidence: Omit<WindowEvidence, 'excluded' | 'window'>): Shortfall[] {
  const need: Record<Shortfall['item'], number> = {
    loggedDays: reviewRules.loggedDays, weighIns: reviewRules.weighIns,
    firstWeekWeighIns: reviewRules.edgeWeighIns, lastWeekWeighIns: reviewRules.edgeWeighIns,
  };
  return (Object.keys(need) as Shortfall['item'][])
    .filter((item) => evidence[item] < need[item]).map((item) => ({ item, have: evidence[item], need: need[item] }));
}

/** Least-squares slope in kg per day. Callers guarantee at least two distinct days. */
function weightSlope(points: readonly WeighIn[], origin: string): number {
  const xs = points.map((point) => daysBetween(origin, point.day));
  const meanX = mean(xs);
  const meanY = mean(points.map((point) => point.kg));
  const covariance = points.reduce((sum, point, index) => sum + (xs[index] - meanX) * (point.kg - meanY), 0);
  return covariance / xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
}

export function expenditureEstimate(input: {
  window: DayRange; days: readonly ClassifiedDay[]; weighIns: readonly WeighIn[]; referenceWeightKg: number;
}): ExpenditureEstimate {
  const { window } = input;
  const inWindow = <T extends { day: string }>(rows: readonly T[]) => rows.filter(({ day }) => day >= window.from && day <= window.to);
  const days = inWindow(input.days);
  const weighIns = inWindow(input.weighIns);
  const logged = days.filter((day) => day.status === 'logged');
  const count = (reason: ExcludedDayStatus) => days.filter((day) => day.reasons.includes(reason)).length;
  const evidence: WindowEvidence = {
    window, loggedDays: logged.length, weighIns: weighIns.length,
    firstWeekWeighIns: weighIns.filter(({ day }) => day < shiftDay(window.from, reviewRules.edgeDays)).length,
    lastWeekWeighIns: weighIns.filter(({ day }) => day > shiftDay(window.to, -reviewRules.edgeDays)).length,
    excluded: {
      noEntries: count('noEntries'), notFullyLogged: count('notFullyLogged'), pendingReview: count('pendingReview'),
      unknownKcal: count('unknownKcal'), probablyIncomplete: count('probablyIncomplete'),
    },
  };
  if (evidenceShortfall(evidence).length) return { ...evidence, status: 'insufficient' };
  const slope = weightSlope(weighIns, window.from);
  const meanIntakeKcal = mean(logged.map((day) => day.kcal));
  return {
    ...evidence, status: 'known', meanIntakeKcal, rawKcal: meanIntakeKcal - slope * kcalPerKg,
    slopeKgPerWeek: slope * 7, slopePctPerWeek: slope * 7 / input.referenceWeightKg * 100,
  };
}

/** NUT-7: halfway from the previous estimate toward the window's raw value. */
export const dampEstimate = (previousKcal: number, rawKcal: number) => previousKcal + (rawKcal - previousKcal) / 2;

// ── Review schedule (NUT-7, PLAN-6) ───────────────────────────────────────────
/**
 * The next day a review may run; due when it is not after today. Due days fall every 7 days from the day the
 * current nutrition targets started, from day 14 of the starting plan. Only the current period counts, so a missed review is never replayed.
 * A review that ran late moves the next one back: two reviews are always at least 7 days apart, so they never judge nearly the same days.
 */
export function nextReviewDay({ today, startedDay, targetStartDay, lastReviewDay }: {
  today: string; startedDay: string; targetStartDay: string; lastReviewDay: string | null;
}): string {
  const { cadenceDays, firstReviewDay } = reviewRules;
  const period = Math.max(1, Math.floor(daysBetween(targetStartDay, today) / cadenceDays));
  let due = shiftDay(targetStartDay, period * cadenceDays);
  if (lastReviewDay !== null && lastReviewDay >= due) due = shiftDay(due, cadenceDays);
  const first = shiftDay(startedDay, firstReviewDay);
  while (due < first) due = shiftDay(due, cadenceDays);
  const earliest = lastReviewDay === null ? due : shiftDay(lastReviewDay, cadenceDays);
  return earliest > due ? earliest : due;
}

// ── Under-Floor Signal (NUT-10) ───────────────────────────────────────────────
export interface UnderFloor { raised: boolean; meanIntakeKcal: number | null }

/** `days` are closed days in any order; only the latest 7 Logged Days count. */
export function underFloor(days: readonly ClassifiedDay[], floor: CalorieFloor): UnderFloor {
  const recent = days.filter((day) => day.status === 'logged').sort((a, b) => b.day.localeCompare(a.day)).slice(0, reviewRules.underFloorDays);
  if (recent.length < reviewRules.underFloorDays) return { raised: false, meanIntakeKcal: null };
  const meanIntakeKcal = mean(recent.map((day) => day.kcal));
  return { raised: meanIntakeKcal < floor.kcal - epsilon, meanIntakeKcal };
}

/**
 * SAFE-5: raised at the last two reviews in a row. Null when that isn't known, which neither raises nor clears.
 * `reviews` are the readable ones, newest first; `unreadableDueDays` holds a null for each without a usable date.
 * Due days are at least one cadence apart, so an undated review fits only where a whole one is missing.
 */
export function sustainedUnderFloor(
  [latest, previous]: readonly { dueDay: string; underFloorRaised: boolean }[], unreadableDueDays: readonly (string | null)[], today: string,
): boolean | null {
  if (!latest) return null;
  const { cadenceDays } = reviewRules;
  const newer = unreadableDueDays.filter((day) => day === null ? daysBetween(latest.dueDay, today) >= cadenceDays : day > latest.dueDay).length;
  // With one newer review, the latest readable one is still half of the pair.
  if (newer > 1 || (newer === 1 && latest.underFloorRaised)) return null;
  if (!latest.underFloorRaised) return false;
  const between = unreadableDueDays.some((day) => !previous
    || (day === null ? daysBetween(previous.dueDay, latest.dueDay) >= 2 * cadenceDays : day > previous.dueDay));
  return between ? null : previous?.underFloorRaised === true;
}

// ── kcal target (NUT-7, NUT-8, NUT-9) ─────────────────────────────────────────
export const kcalNoChangeReasons = ['insufficientEvidence', 'maintenanceBand', 'underFloor', 'floorReached', 'deadband'] as const;
export type KcalNoChangeReason = typeof kcalNoChangeReasons[number];
export const kcalGuardrails = ['lossTooFast', 'gainTooFast'] as const;
export type KcalGuardrail = typeof kcalGuardrails[number];
export type KcalDecision = {
  before: number;
  /** The formula result before any guardrail, floor or cap. */
  formulaKcal: number;
  /** Whole kcal at or above the exact NUT-8 floor. */
  floorKcal: number;
  guardrail: KcalGuardrail | null;
  /** The chosen loss rate would need a target below the floor (NUT-8). */
  rateUnreachable: boolean;
  suggestedSlowerPreset: GoalSelection['ratePreset'];
} & (
  | { status: 'noChange'; reason: Exclude<KcalNoChangeReason, 'insufficientEvidence'> }
  | {
    status: 'proposal'; after: number; direction: 'up' | 'down';
    floorApplied: boolean; capApplied: boolean;
    /** The floor rose past the 250 kcal cap, and the floor wins (NUT-8). */
    exceedsCap: boolean;
  }
);

export function rateGuardrail(goal: Goal, slopePctPerWeek: number): KcalGuardrail | null {
  if (goal === 'fatLoss' && slopePctPerWeek < reviewRules.fastestLossPct - epsilon) return 'lossTooFast';
  if (goal === 'muscleGain' && slopePctPerWeek > reviewRules.fastestGainPct + epsilon) return 'gainTooFast';
  return null;
}

/** The step order is part of the contract (NUT-7): formula, guardrail, floor, Under-Floor block, cap, deadband. */
export function evaluateKcalReview(input: {
  smoothedKcal: number; slopePctPerWeek: number; selection: GoalSelection; referenceWeightKg: number;
  currentTargetKcal: number; floor: CalorieFloor; underFloorRaised: boolean;
}): KcalDecision {
  const { selection, floor, currentTargetKcal: before } = input;
  const { roundingKcal, guardrailStepKcal, capKcal, deadbandKcal, maintenanceBandPct } = reviewRules;
  const floorKcal = Math.ceil(floor.kcal);
  const requested = input.smoothedKcal + calculateDailyEnergyOffset(input.referenceWeightKg, selection);
  const formulaKcal = Math.round(requested / roundingKcal) * roundingKcal;
  const clamp = clampCalorieTarget(requested, floor, selection);
  const guardrail = rateGuardrail(selection.goal, input.slopePctPerWeek);
  const rateUnreachable = clamp.clamped && selection.goal === 'fatLoss' && guardrail === null;
  const base = {
    before, formulaKcal, floorKcal, guardrail, rateUnreachable,
    suggestedSlowerPreset: rateUnreachable ? clamp.suggestedSlowerPreset : null,
  };
  if (selection.goal === 'maintenance' && Math.abs(input.slopePctPerWeek) <= maintenanceBandPct + epsilon) {
    return { ...base, status: 'noChange', reason: 'maintenanceBand' };
  }

  let after = formulaKcal;
  if (guardrail === 'lossTooFast' && after <= before) after = before + guardrailStepKcal;
  if (guardrail === 'gainTooFast' && after >= before) after = before - guardrailStepKcal;
  const belowFloor = after < floorKcal;
  after = Math.max(after, floorKcal);
  if (input.underFloorRaised && after < before) return { ...base, status: 'noChange', reason: 'underFloor' };
  const capped = Math.min(Math.max(after, before - capKcal), before + capKcal);
  const exceedsCap = capped < floorKcal;
  const capApplied = capped !== after && !exceedsCap;
  after = exceedsCap ? floorKcal : capped;
  const floorApplied = after === floorKcal && (belowFloor || exceedsCap);
  if (Math.abs(after - before) < deadbandKcal) return { ...base, status: 'noChange', reason: floorApplied ? 'floorReached' : 'deadband' };
  return { ...base, status: 'proposal', after, direction: after > before ? 'up' : 'down', floorApplied, capApplied, exceedsCap };
}

// ── Protein floor (NUT-11) ────────────────────────────────────────────────────
export const proteinNoChangeReasons = ['trendWeightUnknown', 'weightSteady', 'sameFloor'] as const;
export type ProteinNoChangeReason = typeof proteinNoChangeReasons[number];
export type ProteinDecision = { before: number } & (
  | { status: 'noChange'; reason: ProteinNoChangeReason }
  | { status: 'proposal'; after: number; direction: 'up' | 'down'; trendWeightKg: number; changeKg: number; factorGPerKg: number }
);

/** `trendWeightKg` is the current Trend Weight or null; a Profile or older weight must never be passed. */
export function evaluateProteinFloor({ trendWeightKg, basisWeightKg, currentFloorG: before, goal }: {
  trendWeightKg: number | null; basisWeightKg: number; currentFloorG: number; goal: Goal;
}): ProteinDecision {
  if (trendWeightKg === null) return { before, status: 'noChange', reason: 'trendWeightUnknown' };
  const changeKg = trendWeightKg - basisWeightKg;
  if (Math.abs(changeKg) < reviewRules.proteinMoveKg - epsilon) return { before, status: 'noChange', reason: 'weightSteady' };
  const after = calculateProteinFloor(trendWeightKg, goal);
  if (after === before) return { before, status: 'noChange', reason: 'sameFloor' };
  return { before, status: 'proposal', after, direction: after > before ? 'up' : 'down', trendWeightKg, changeKg, factorGPerKg: proteinFactorGPerKg(goal) };
}

// ── Rate of gain (NUT-3) ──────────────────────────────────────────────────────
export type RateOfGain = 'onPace' | 'slower' | 'faster' | 'notYetAvailable';

/** Null outside Muscle Gain. `observedPctPerWeek` comes from the latest known review, when it ran under Muscle Gain. */
export function rateOfGainStatus(selection: GoalSelection, observedPctPerWeek: number | null): RateOfGain | null {
  if (selection.goal !== 'muscleGain') return null;
  if (observedPctPerWeek === null) return 'notYetAvailable';
  if (rateGuardrail('muscleGain', observedPctPerWeek) || observedPctPerWeek > selection.ratePreset + reviewRules.gainTolerancePct + epsilon) return 'faster';
  return observedPctPerWeek < selection.ratePreset - reviewRules.gainTolerancePct - epsilon ? 'slower' : 'onPace';
}
