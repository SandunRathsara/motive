import { applyPlanChangeIn, backdateStartingPlanIn, declinePlanChangeIn } from '@/features/plan/verification';
import type { VerificationScenario } from '@/lib/contracts/verification-scenario';
import type { SqlConnection } from '@/lib/persistence';
import { reviewTrainingIn } from './services/training-review';
import { createWorkoutRepository } from './services/workout-repository';
import { deloadPrescription } from './workouts.deload';
import { isBodyweight } from './workouts.history';
import { trainingWeekBounds } from './workouts.schedule';
import type { SessionTemplate } from './workouts.schemas';

/**
 * Back-dated training records for the verification build (§10b). Proposals come from the real review and the
 * real Apply and Not now, run at past times; only sessions and Plan v1's date are made up.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const weeklySessionTarget = 4;

/** Monday 04:00 of the training week `weeksAgo` before the current one. */
function weekStart(now: number, weeksAgo: number): number {
  let start = trainingWeekBounds(now).startMs;
  for (let week = 0; week < weeksAgo; week++) start = trainingWeekBounds(start - 1).startMs;
  return start;
}

/** `gaining` reaches the top of the range at a higher load each time, so it never Stalls; `flat` repeats one result. */
async function seedSession(tx: SqlConnection, template: SessionTemplate, startedAt: number, step: { gaining: number } | 'flat', deload = false) {
  const repository = createWorkoutRepository(tx);
  const id = `fixture-${startedAt}`;
  const exercises = deload ? deloadPrescription(template.exercises) : template.exercises;
  await repository.insertSession({
    id, templateId: template.id, startedAt, endedAt: startedAt + HOUR, completed: true, deload,
    prescription: { templateName: template.name, exercises },
  });
  let minutes = 0;
  for (const exercise of exercises) {
    const { min, max } = exercise.repRange;
    for (let index = 0; index < exercise.workingSets; index++) {
      await repository.insertSet({
        id: `${id}-${exercise.id}-${index}`, sessionId: id, templateExerciseId: exercise.id, exerciseId: exercise.exerciseId, index, type: 'working',
        loadKg: isBodyweight(exercise.exerciseId) ? null : 40 + (step === 'flat' ? 0 : step.gaining * exercise.incrementKg),
        reps: step === 'flat' ? Math.min(min + 1, max) : max, committedAt: startedAt + ++minutes * 60_000, editedAt: null,
      });
    }
  }
}

/** Plan v1 the day before `weeks` full closed weeks, each with sessions on the given days (0 = Monday), at 18:00. */
async function seedWeeks(tx: SqlConnection, now: number, weeks: number, days: readonly number[], sets: 'gaining' | 'flat' = 'gaining') {
  const plan = await backdateStartingPlanIn(tx, weekStart(now, weeks) - DAY, { weeklySessionTarget });
  let done = 0;
  for (let week = weeks; week > 0; week--) {
    for (const day of days) {
      const startedAt = weekStart(now, week) + day * DAY + 14 * HOUR;
      await seedSession(tx, plan.trainingProgram.rotation[0], startedAt, sets === 'flat' ? 'flat' : { gaining: done++ });
    }
  }
}

/** Three equal sessions inside 14 days: every exercise Stalls on the third. The plan is too new for a Frequency Change. */
async function seedStalls(tx: SqlConnection, now: number): Promise<SessionTemplate> {
  const plan = await backdateStartingPlanIn(tx, now - 13 * DAY, { weeklySessionTarget });
  const template = plan.trainingProgram.rotation[0];
  for (const daysAgo of [12, 8, 3]) await seedSession(tx, template, now - daysAgo * DAY, 'flat');
  return template;
}

/** A Frequency Change 4 → 3 proposed by the real review and resolved `daysAgo`. */
async function seedResolvedFrequency(tx: SqlConnection, now: number, daysAgo: number, days: readonly number[], resolve: typeof applyPlanChangeIn | typeof declinePlanChangeIn) {
  await seedWeeks(tx, now, 6, days);
  const at = now - daysAgo * DAY;
  await reviewTrainingIn(tx, at - HOUR);
  await resolve(tx, 1, at);
}

export const trainingVerificationScenarios: readonly VerificationScenario[] = [
  { id: 'frequency-down', group: 'training', title: 'Frequency Change down: 2 of 4 sessions for 3 weeks', load: (tx, now) => seedWeeks(tx, now, 3, [1, 3]) },
  { id: 'frequency-up', group: 'training', title: 'Frequency Change up: 5 of 4 sessions for 3 weeks', load: (tx, now) => seedWeeks(tx, now, 3, [0, 1, 2, 4, 5]) },
  { id: 'deload-due', group: 'training', title: 'Deload due: every exercise stalled', load: async (tx, now) => { await seedStalls(tx, now); } },
  {
    id: 'deload-active', group: 'training', title: 'Active Deload: 1 of 4 sessions done',
    async load(tx, now) {
      const template = await seedStalls(tx, now);
      await reviewTrainingIn(tx, now - 2 * DAY - HOUR);
      await applyPlanChangeIn(tx, 1, now - 2 * DAY);
      await seedSession(tx, template, now - DAY, 'flat', true);
    },
  },
  { id: 'not-now-13', group: 'training', title: 'Not now 13 days ago: still quiet', load: (tx, now) => seedResolvedFrequency(tx, now, 13, [1, 3], declinePlanChangeIn) },
  { id: 'not-now-15', group: 'training', title: 'Not now 15 days ago: suggested again', load: (tx, now) => seedResolvedFrequency(tx, now, 15, [1, 3], declinePlanChangeIn) },
  { id: 'apply-6', group: 'training', title: 'Applied 6 days ago: Revert available', load: (tx, now) => seedResolvedFrequency(tx, now, 6, [0, 2, 4], applyPlanChangeIn) },
  { id: 'apply-8', group: 'training', title: 'Applied 8 days ago: Revert gone', load: (tx, now) => seedResolvedFrequency(tx, now, 8, [0, 2, 4], applyPlanChangeIn) },
  { id: 'pending-and-held', group: 'training', title: 'Deload pending, Frequency Change held', load: (tx, now) => seedWeeks(tx, now, 3, [3], 'flat') },
];
