import { progressionHistory, progressionPrescription, type SessionWithSets } from '../workouts.history';
import { computeProgression, type ProgressionResult } from '../workouts.progression';
import { isSessionCompleted, type TrainingWeek } from '../workouts.schedule';
import type { SetEntry, TemplateExercise, TrainingProgram } from '../workouts.schemas';
import type { UnreadableTraining, WorkoutRepository } from './workout-repository';

/** Every session with its sets, oldest first, and what couldn't be read. Reads through whichever connection the repository is bound to. */
export async function loadTraining(repository: WorkoutRepository): Promise<{ sessions: SessionWithSets[]; unreadable: UnreadableTraining }> {
  const { sessions, sets, unreadable } = await repository.readTraining();
  const bySession = new Map<string, SetEntry[]>();
  for (const set of sets) {
    const logged = bySession.get(set.sessionId);
    if (logged) logged.push(set); else bySession.set(set.sessionId, [set]);
  }
  return {
    sessions: sessions.map((session) => ({ ...session, sets: (bySession.get(session.id) ?? []).sort((a, b) => a.index - b.index || a.committedAt - b.committedAt) })),
    unreadable,
  };
}

/** An unreadable workout's own start may be the damaged value; it could then lie anywhere. */
const mayStartWithin = (startedAt: number, fromMs: number, beforeMs: number) =>
  !Number.isSafeInteger(startedAt) || startedAt < 0 || (startedAt >= fromMs && startedAt < beforeMs);

/**
 * Progression of one Template Exercise over finished sessions, oldest first (TRN-5, TRN-6). A workout that can't be read
 * in full is not judged: the recommendation before it stays, and the sessions on either side of it are not "in a row".
 * It may have changed the load, so the session after it is judged from the first load logged, as on first use.
 * A wholly unreadable workout may have held any exercise, so it separates the sessions of each.
 */
export function progressionOf(exercise: TemplateExercise, sessions: readonly SessionWithSets[], unreadable: UnreadableTraining): { progression: ProgressionResult; leftOut: string[] } {
  // Deload sessions are no part of progression, readable or not (TRN-10).
  const lost = unreadable.sessions.filter((session) => !session.deload);
  const leftOut = lost.map((session) => session.id);
  const runs: SessionWithSets[][] = [[]];
  let previousStart = 0;
  const separate = (beforeMs: number) => {
    if (lost.some(({ startedAt }) => mayStartWithin(startedAt, previousStart, beforeMs))) runs.push([]);
  };
  for (const session of sessions) {
    if (session.endedAt === null || session.deload) continue;
    const damaged = unreadable.sets.filter((set) => set.sessionId === session.id);
    if (damaged.length) {
      const prescribed = new Set(session.prescription.exercises.map(({ id }) => id));
      // A set whose own exercise can't be told may be any of the session's.
      if (prescribed.has(exercise.id) && damaged.some(({ templateExerciseId: id }) => id === exercise.id || !prescribed.has(id))) {
        leftOut.push(session.id);
        runs.push([]);
        continue;
      }
    }
    separate(session.startedAt + 1);
    previousStart = session.startedAt;
    runs[runs.length - 1].push(session);
  }
  separate(Infinity);
  const results = runs.map((run) => computeProgression(progressionPrescription(exercise), progressionHistory(run, exercise.id)));
  const current = results[results.length - 1];
  const lastJudged = results.filter((result) => result.sessionCount > 0).at(-1) ?? current;
  const judged = results.flatMap((result) => result.sessions);
  return {
    progression: {
      ...lastJudged, sessions: judged, sessionCount: judged.length,
      stall: { ...current.stall, events: results.flatMap((result) => result.stall.events) },
    },
    leftOut,
  };
}

/** Dated Stall events, non-Deload history size and the workouts left out per Template Exercise of a program (TRN-6, TRN-10). */
export function stallHistoryOf(program: TrainingProgram, sessions: readonly SessionWithSets[], unreadable: UnreadableTraining) {
  const endedAt = new Map(sessions.map((session) => [session.id, session.endedAt]));
  return program.rotation.flatMap((template) => template.exercises.map((exercise) => {
    const { progression, leftOut } = progressionOf(exercise, sessions, unreadable);
    return {
      templateExerciseId: exercise.id, exerciseId: exercise.exerciseId, templateId: template.id,
      sessionCount: progression.sessionCount, leftOut,
      stalls: progression.stall.events.map((event) => ({ sessionId: event.sessionId, kind: event.kind, at: endedAt.get(event.sessionId) ?? 0 })),
    };
  }));
}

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
