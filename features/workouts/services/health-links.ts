import { getHealthWorkouts } from '@/features/health';
import { linkWorkouts, type LinkableWorkout } from '../workouts.linking';
import type { WorkoutSession } from '../workouts.schemas';
import { createWorkoutRepository } from './workout-repository';

/** What each cached Health workout is to Motive (SIG-9, SIG-11): context for one session, or Other Activity. */
export function healthLinkTexts(sessions: readonly WorkoutSession[], workouts: readonly LinkableWorkout[], now: number): Record<string, string> {
  const names = new Map(sessions.map((session) => [session.id, session.prescription.templateName]));
  const { links, otherActivity } = linkWorkouts(sessions, workouts, now);
  return Object.fromEntries([
    ...links.map(({ workoutId, sessionId }) => [workoutId, `Linked to ${names.get(sessionId)}`]),
    ...otherActivity.map(({ id }) => [id, 'Other Activity']),
  ]);
}

export async function readHealthLinkTexts(now = Date.now()): Promise<Record<string, string>> {
  const workouts = await getHealthWorkouts({ from: 0, to: now }, { now });
  if (!workouts.known) return {};
  return healthLinkTexts((await createWorkoutRepository().listSessions({ order: 'asc' })).rows, workouts.value, now);
}
