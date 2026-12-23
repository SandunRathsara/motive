import type { PlanChangeEvaluation } from '@/lib/contracts/plan-change';
import type { StallKind } from './workouts.progression';
import type { TemplateExercise } from './workouts.schemas';

/** The Deload rule and prescription (TRN-10). Pure. The input has no Health Signal: signals have no say here (TRN-11). */
const DAY = 86_400_000;
export const stallWindowDays = 14;
/** An exercise counts once it has this many sessions of non-Deload history. */
export const deloadMinimumSessions = 3;

export interface DeloadRuleInput {
  /** Template Exercises of the current Training Program: progression is per template (TRN-5). */
  exercises: readonly {
    name: string; sessionCount: number; stalls: readonly { kind: StallKind; at: number }[];
    /** Workouts left out because they couldn't be read, which may have been sessions of this exercise. */
    unreadable?: number;
  }[];
  /** Becomes N, fixed in the proposal. */
  weeklyTarget: number;
  /** A Deload is still running. */
  active: boolean;
  /** Stalls up to the latest applied Deload were already answered by it, so one plateau is handled once. */
  lastDeloadAt: number | null;
  now: number;
}

export interface DeloadFindings {
  eligibleCount: number;
  stalledCount: number;
  sessions: number;
  /** The latest Stall of each stalled exercise. */
  exercises: { name: string; kind: StallKind; at: number }[];
}

export function evaluateDeload(input: DeloadRuleInput): PlanChangeEvaluation<DeloadFindings> {
  if (input.active) return { status: 'noFire', reason: 'deloadActive' };
  const eligible = input.exercises.filter((exercise) => exercise.sessionCount >= deloadMinimumSessions);
  if (!eligible.length) return { status: 'noFire', reason: 'tooLittleHistory' };
  const from = input.now - stallWindowDays * DAY;
  const stalled = eligible.flatMap(({ name, stalls }) => {
    const latest = stalls.filter((stall) => stall.at >= from && stall.at <= input.now && stall.at > (input.lastDeloadAt ?? -Infinity)).at(-1);
    return latest ? [{ name, kind: latest.kind, at: latest.at }] : [];
  });
  // An exercise that may have enough history can only raise the bar, so a damaged workout never lowers it.
  const possiblyEligible = input.exercises.filter((exercise) => exercise.sessionCount + (exercise.unreadable ?? 0) >= deloadMinimumSessions);
  if (!stalled.length || stalled.length * 2 < possiblyEligible.length) return { status: 'noFire', reason: 'tooFewStalls' };
  return {
    status: 'candidate',
    candidate: {
      direction: null, before: null, after: input.weeklyTarget,
      snapshot: { eligibleCount: eligible.length, stalledCount: stalled.length, sessions: input.weeklyTarget, exercises: stalled },
    },
  };
}

/** Same exercises and loads, half the working sets per exercise, rounded up. */
export function deloadPrescription(exercises: readonly TemplateExercise[]): TemplateExercise[] {
  return exercises.map((exercise) => ({ ...exercise, workingSets: Math.ceil(exercise.workingSets / 2) }));
}
