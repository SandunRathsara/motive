import type { PlanChangeEvaluation } from '@/lib/contracts/plan-change';

/** The Frequency Change rule (TRN-10). Pure. */
export const frequencyWindowWeeks = 3;
const minimumTarget = 1;
const maximumTarget = 6;

export interface FrequencyWeek {
  /** Monday, `YYYY-MM-DD`. */
  weekStartDay: string;
  /** Completed Motive sessions; Other Activity never counts (SIG-9). */
  completed: number;
  /** Workouts that couldn't be read and may have counted: the true count lies between `completed` and the sum (TRN-10). */
  unreadable?: number;
  /** The target in effect when the week started. */
  target: number;
}
export interface FrequencyRuleInput {
  /** Closed weeks that started on or after Plan v1, oldest first, zeros included. */
  weeks: readonly FrequencyWeek[];
  currentTarget: number;
}
export interface FrequencyFindings { weeks: FrequencyWeek[]; programWeeks: number }

export function evaluateFrequency({ weeks, currentTarget }: FrequencyRuleInput): PlanChangeEvaluation<FrequencyFindings> {
  if (weeks.length < frequencyWindowWeeks) return { status: 'noFire', reason: 'programTooNew' };
  const recent = weeks.slice(-frequencyWindowWeeks);
  // Each week is judged against its own target. It must also miss today's target the same way, so a change
  // that already matches the weeks behind it (3 a week, target just moved from 4 to 3) can't fire again.
  const fell = (count: (week: FrequencyWeek) => number) => recent.every((week) => count(week) < week.target && count(week) < currentTarget);
  const exceeded = (count: (week: FrequencyWeek) => number) => recent.every((week) => count(week) > week.target && count(week) > currentTarget);
  const least = (week: FrequencyWeek) => week.completed;
  const most = (week: FrequencyWeek) => week.completed + (week.unreadable ?? 0);
  // Only what holds however the unreadable workouts would have counted.
  const below = fell(most);
  const above = exceeded(least);
  if (!below && !above) {
    const undecided = (fell(least) && currentTarget > minimumTarget) || (exceeded(most) && currentTarget < maximumTarget);
    return { status: 'noFire', reason: undecided ? 'unreadableWorkouts' : 'onTarget' };
  }
  const after = below ? currentTarget - 1 : currentTarget + 1;
  if (after < minimumTarget || after > maximumTarget) return { status: 'noFire', reason: 'atLimit' };
  return {
    status: 'candidate',
    candidate: { direction: below ? 'down' : 'up', before: currentTarget, after, snapshot: { weeks: recent, programWeeks: weeks.length } },
  };
}
