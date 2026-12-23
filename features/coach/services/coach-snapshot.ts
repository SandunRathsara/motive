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

/** Completed sessions by day, with the days of what can't be read beside them, so a count that leaves one out is unknown and never smaller. */
export async function readTrainingDays(fromMs: number, beforeMs: number): Promise<Pick<CoachSnapshot, 'completedSessionDays' | 'unreadableSessionDays' | 'unreadableSetDays'>> {
  const repository = createWorkoutRepository(), range = { startedFromMs: fromMs, startedBeforeMs: beforeMs };
  const [{ rows }, unreadable] = await Promise.all([repository.listSessions({ status: 'finished', ...range }), repository.listUnreadable(range)]);
  const dayOf = ({ startedAt }: { startedAt: number }) => dayKey(startedAt);
  return {
    completedSessionDays: rows.filter((session) => session.completed).map(dayOf),
    unreadableSessionDays: unreadable.sessions.map(dayOf), unreadableSetDays: unreadable.sets.map(dayOf),
  };
}

/**
 * Reads the other features' public contracts only. Escalation records have no reader here (SAFE-8). Any failed read
 * rejects, so a partial record is never described to the coach as "no data". Training rows that can't be read don't
 * block the question: they are counted, and the figures they belong to are unknown.
 */
export async function readCoachSnapshot(now: number, planChangeNumber: number | null): Promise<CoachSnapshot> {
  const asOf = dayKey(now);
  const month = { from: shiftDay(asOf, -27), to: asOf };
  const [health, intakes, foodItems, nutrition, week, training, plan, profile, planChange] = await Promise.all([
    getHealthCoachingContext({ now }), getDayIntakes(month), getConfirmedFoodItems({ from: shiftDay(asOf, -6), to: asOf }),
    getNutritionCoachingContext(month), getLastSevenDays(now), readTrainingDays(dayStartMs(month.from), now + 1),
    planStore.current(), createProfileRepository(undefined, () => now).read(),
    planChangeNumber === null ? null : getPlanChange(planChangeNumber),
  ]);
  if (plan.status !== 'present' || !plan.version || (planChangeNumber !== null && !planChange)) throw new CoachError('readFailed');
  const thisWeek = (day: string) => day >= trainingWeekBounds(now).startDay;
  return {
    asOf, health, intakes, foodItems, nutrition, sessions: week.sessions.map(toCoachSession), ...training,
    sessionsThisWeek: training.unreadableSessionDays.some(thisWeek) ? null : training.completedSessionDays.filter(thisWeek).length,
    plan: { versionNumber: plan.version.number, state: plan.version.snapshot },
    ageYears: profile.profile?.age ?? null, planChange,
  };
}
