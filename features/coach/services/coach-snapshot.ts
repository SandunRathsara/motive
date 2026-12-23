import { getConfirmedFoodItems, getDayIntakes } from '@/features/food';
import { getHealthCoachingContext } from '@/features/health';
import { getNutritionCoachingContext } from '@/features/nutrition';
import { getPlanChange, planStore } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import { createWorkoutRepository, getExerciseById, getLastSevenDays, trainingWeekBounds } from '@/features/workouts';
import { dayKey } from '@/lib/utils/time';
import { CoachError } from '../coach.errors';
import type { CoachSession, CoachSnapshot } from '../coach.context';
import { dayStartMs, shiftDay } from '../coach.days';

type LoggedSession = Awaited<ReturnType<typeof getLastSevenDays>>['sessions'][number];

/** Sets grouped by exercise in the order they were done. */
function toCoachSession(session: LoggedSession): CoachSession {
  const exercises = new Map<string, { name: string; sets: CoachSession['exercises'][number]['sets'][number][] }>();
  for (const { exerciseId, type, loadKg, reps } of session.sets) {
    const entry = exercises.get(exerciseId) ?? { name: getExerciseById(exerciseId)?.name ?? 'Unknown exercise', sets: [] };
    entry.sets.push({ type, loadKg, reps });
    exercises.set(exerciseId, entry);
  }
  return { id: session.sessionId, day: session.day, templateName: session.templateName, deload: session.deload, exercises: [...exercises.values()] };
}

/** Day keys of completed sessions, one per session. Rejects on an unreadable one: a count that leaves it out would state a day without training. */
export async function completedSessionDays(fromMs: number, beforeMs: number): Promise<string[]> {
  const { rows, skippedCount } = await createWorkoutRepository().listSessions({ status: 'finished', startedFromMs: fromMs, startedBeforeMs: beforeMs });
  if (skippedCount) throw new CoachError('readFailed');
  return rows.filter((session) => session.completed).map((session) => dayKey(session.startedAt));
}

/**
 * Reads the other features' public contracts only. Escalation records have no reader here (SAFE-8). Any failed read
 * rejects, so a partial record is never described to the coach as "no data".
 */
export async function readCoachSnapshot(now: number, planChangeNumber: number | null): Promise<CoachSnapshot> {
  const asOf = dayKey(now);
  const month = { from: shiftDay(asOf, -27), to: asOf };
  const [health, intakes, foodItems, nutrition, week, days, weekDays, plan, profile, planChange] = await Promise.all([
    getHealthCoachingContext({ now }), getDayIntakes(month), getConfirmedFoodItems({ from: shiftDay(asOf, -6), to: asOf }),
    getNutritionCoachingContext(month), getLastSevenDays(now), completedSessionDays(dayStartMs(month.from), now + 1),
    completedSessionDays(trainingWeekBounds(now).startMs, now + 1), planStore.current(), createProfileRepository(undefined, () => now).read(),
    planChangeNumber === null ? null : getPlanChange(planChangeNumber),
  ]);
  if (plan.status !== 'present' || !plan.version || (planChangeNumber !== null && !planChange)) throw new CoachError('readFailed');
  return {
    asOf, health, intakes, foodItems, nutrition, sessions: week.sessions.map(toCoachSession), completedSessionDays: days,
    sessionsThisWeek: weekDays.length, plan: { versionNumber: plan.version.number, state: plan.version.snapshot },
    ageYears: profile.profile?.age ?? null, planChange,
  };
}
