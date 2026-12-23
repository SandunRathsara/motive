import { WorkoutsError } from '../workouts.errors';
import { progressionHistory, progressionPrescription, type SessionWithSets } from '../workouts.history';
import { computeProgression } from '../workouts.progression';
import type { SetEntry, TrainingProgram } from '../workouts.schemas';
import type { WorkoutRepository } from './workout-repository';

/** Every session with its sets, oldest first. Reads through whichever connection the repository is bound to. */
export async function loadSessions(repository: WorkoutRepository): Promise<SessionWithSets[]> {
  const sessions = await repository.listSessions({ order: 'asc' });
  const sets = await repository.listSets();
  const bySession = new Map<string, SetEntry[]>();
  for (const set of sets.rows) bySession.set(set.sessionId, [...(bySession.get(set.sessionId) ?? []), set]);
  return sessions.rows.map((session) => ({ ...session, sets: (bySession.get(session.id) ?? []).sort((a, b) => a.index - b.index || a.committedAt - b.committedAt) }));
}

/** For a decision built on counts: an unreadable session or set rejects instead of counting as training that didn't happen. */
export async function loadEverySession(repository: WorkoutRepository): Promise<SessionWithSets[]> {
  const skipped = (await repository.listSessions()).skippedCount + (await repository.listSets()).skippedCount;
  if (skipped) throw new WorkoutsError('invalidRows', skipped);
  return loadSessions(repository);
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
