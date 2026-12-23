import { useActiveWorkout } from '@/store/active-workout';
import type { SetEntry, WorkoutSession } from '../workouts.schemas';
import { runningRest } from '../workouts.session-view';
import { armSetTimer } from '../workouts.timing';

/** Makes a session the active one for Today, S3 and the quick-add. */
export function beginActiveSession(session: Pick<WorkoutSession, 'id' | 'prescription'> & { sets?: readonly SetEntry[] }, at = Date.now()) {
  const store = useActiveWorkout.getState();
  // Only when the store doesn't know the session yet (a relaunch), so a rest skipped or extended here is left alone.
  const rest = store.activeSessionId === session.id ? null : runningRest(session.prescription, session.sets ?? [], at);
  store.begin(session.id);
  if (rest) store.startRest(rest.deadlineMs, rest.durationSeconds);
  // The first set tile became actionable when the session opened; a resumed session starts timing from the resume.
  if (!useActiveWorkout.getState().setTimer) store.setSetTimer(armSetTimer(at));
}
