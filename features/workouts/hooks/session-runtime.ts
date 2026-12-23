import { useActiveWorkout } from '@/store/active-workout';
import type { WorkoutSession } from '../workouts.schemas';
import { armSetTimer } from '../workouts.timing';

/** Makes a session the active one for Today, S3 and the quick-add. */
export function beginActiveSession(session: Pick<WorkoutSession, 'id'>, at = Date.now()) {
  const store = useActiveWorkout.getState();
  store.begin(session.id);
  // The first set tile became actionable when the session opened; a resumed session starts timing from the resume.
  if (!useActiveWorkout.getState().setTimer) store.setSetTimer(armSetTimer(at));
}
