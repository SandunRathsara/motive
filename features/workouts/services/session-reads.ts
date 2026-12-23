import { progressionHistory, progressionPrescription, type SessionWithSets } from '../workouts.history';
import { computeProgression } from '../workouts.progression';
import { isSessionCompleted, type TrainingWeek } from '../workouts.schedule';
import type { SetEntry, TrainingProgram } from '../workouts.schemas';
import type { UnreadableTraining, WorkoutRepository } from './workout-repository';

/** Every session with its sets, oldest first. Reads through whichever connection the repository is bound to. */
export async function loadSessions(repository: WorkoutRepository): Promise<SessionWithSets[]> {
  const sessions = await repository.listSessions({ order: 'asc' });
  const sets = await repository.listSets();
  const bySession = new Map<string, SetEntry[]>();
  for (const set of sets.rows) bySession.set(set.sessionId, [...(bySession.get(set.sessionId) ?? []), set]);
  return sessions.rows.map((session) => ({ ...session, sets: (bySession.get(session.id) ?? []).sort((a, b) => a.index - b.index || a.committedAt - b.committedAt) }));
}

/** Dated Stall events and non-Deload history size per Template Exercise of a program (TRN-6, TRN-10). */
export function stallHistoryOf(program: TrainingProgram, sessions: readonly SessionWithSets[]) {
  const endedAt = new Map(sessions.map((session) => [session.id, session.endedAt]));
  return program.rotation.flatMap((template) => template.exercises.map((exercise) => {
    const result = computeProgression(progressionPrescription(exercise), progressionHistory(sessions, exercise.id));
    return {
      templateExerciseId: exercise.id, exerciseId: exercise.exerciseId, templateId: template.id,
      sessionCount: result.sessionCount,
      stalls: result.stall.events.map((event) => ({ sessionId: event.sessionId, kind: event.kind, at: endedAt.get(event.sessionId) ?? 0 })),
    };
  }));
}

/** An unreadable workout's own start may be the damaged value; it could then lie anywhere. */
const mayStartWithin = (startedAt: number, fromMs: number, beforeMs: number) =>
  !Number.isSafeInteger(startedAt) || startedAt < 0 || (startedAt >= fromMs && startedAt < beforeMs);

/**
 * What a week's workouts are known to add up to (TRN-10): `completed` for certain, and `unreadable` more that may have counted.
 * A stored `completed` stands when the working sets behind it can't be read.
 */
export function reviewWeekCount(week: TrainingWeek, sessions: readonly SessionWithSets[], unreadable: UnreadableTraining) {
  const damaged = new Set(unreadable.sets.map((set) => set.sessionId));
  const finished = sessions.filter((session) => session.endedAt !== null && session.startedAt >= week.startMs && session.startedAt < week.endMs);
  const uncounted = finished.filter((session) => !session.completed && !isSessionCompleted(session));
  const unknown = uncounted.filter((session) => damaged.has(session.id)).length
    + unreadable.sessions.filter((session) => mayStartWithin(session.startedAt, week.startMs, week.endMs)).length;
  return { completed: finished.length - uncounted.length, ...(unknown ? { unreadable: unknown } : {}) };
}

/**
 * {@link stallHistoryOf} for a proposal, which a damaged workout must never cause. A workout that can't be read in full
 * is left out of the exercise's history and also ends the run before it: the sessions on either side of it
 * are not "in a row" (TRN-6). The load after it is judged from the first one logged, as on first use (TRN-5).
 */
export function reviewStallHistory(program: TrainingProgram, sessions: readonly SessionWithSets[], unreadable: UnreadableTraining) {
  const counted = sessions.filter((session) => session.endedAt !== null && !session.deload);
  const leftOut = new Set(unreadable.sessions.map((session) => session.id));
  const exercises = program.rotation.flatMap((template) => template.exercises.map((exercise) => {
    const runs: SessionWithSets[][] = [[]];
    let damaged = 0;
    let previousStart = 0;
    for (const session of counted) {
      const prescribed = new Set(session.prescription.exercises.map(({ id }) => id));
      // A set whose own exercise can't be told may be any of the session's.
      if (prescribed.has(exercise.id) && unreadable.sets.some((set) => set.sessionId === session.id
        && (set.templateExerciseId === exercise.id || !prescribed.has(set.templateExerciseId)))) {
        damaged += 1;
        leftOut.add(session.id);
        runs.push([]);
        continue;
      }
      if (unreadable.sessions.some(({ startedAt }) => mayStartWithin(startedAt, previousStart, session.startedAt + 1))) runs.push([]);
      previousStart = session.startedAt;
      runs[runs.length - 1].push(session);
    }
    const histories = runs.flatMap((run) => stallHistoryOf({ ...program, rotation: [{ ...template, exercises: [exercise] }] }, run));
    return {
      exerciseId: exercise.exerciseId, sessionCount: histories.reduce((sum, { sessionCount }) => sum + sessionCount, 0),
      stalls: histories.flatMap(({ stalls }) => stalls), unreadable: damaged + unreadable.sessions.length,
    };
  }));
  return { exercises, unreadableCount: leftOut.size };
}
