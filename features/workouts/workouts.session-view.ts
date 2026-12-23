import { formatSet } from './workouts.format';
import { defaultRestSeconds, restSecondsFor } from './workouts.history';
import type { ActualSet, ProgressionResult, RecommendedSet } from './workouts.progression';
import type { ExerciseLibraryEntry, SetEntry, SetType, TemplateExercise, WorkoutSession } from './workouts.schemas';

/**
 * The active session (S3) as the chat and the summary header read it: each exercise's prescription, its
 * committed sets in the order they were logged, and what progression recommends. Pure; the conversation
 * itself is derived from this in `workouts.chat.ts`.
 */

export interface SessionSetView {
  id: string;
  /** "Set 2", "Warmup 1", "Extra set". */
  label: string;
  type: SetType;
  loadKg: number | null;
  reps: number;
  committedAt: number;
}

export interface SessionExerciseView {
  templateExerciseId: string;
  exerciseId: string;
  name: string;
  bodyweight: boolean;
  /** "3 × 6–10". */
  prescriptionText: string;
  /** "2 of 3 sets". */
  progressText: string;
  /** "80 × 9, 80 × 8": the logged working sets. */
  setsText: string;
  workingSets: number;
  complete: boolean;
  /** Load step for the stepper: the exercise's increment (reps always step by 1). */
  incrementKg: number;
  repRange: { min: number; max: number };
  restSeconds: number;
  /** Load Reset reason, e.g. "Reset after 2 sessions under 6 reps"; null otherwise. */
  reasonLine: string | null;
  /** Committed sets, warmups included, in logged order. */
  sets: SessionSetView[];
  /** One per prescribed working set; null on the exercise's first session (TRN-3). */
  recommendedSets: RecommendedSet[] | null;
  /** Last session's working sets, by index. */
  lastSets: ActualSet[];
}

export interface RestState { deadlineMs: number; durationSeconds: number }

/**
 * The rest still running at `at` after a session's last set, read from the record because the deadline itself is
 * only in memory (TRN-3). Editing a set doesn't move when it was committed, so an edit never starts a rest.
 * A set from the future means the clock was set back, so nothing is known about its rest.
 */
export function runningRest(prescription: WorkoutSession['prescription'], sets: readonly SetEntry[], at: number): RestState | null {
  if (sets.length === 0) return null;
  const last = sets.reduce((latest, set) => (set.committedAt > latest.committedAt ? set : latest));
  const exercise = prescription.exercises.find((candidate) => candidate.id === last.templateExerciseId);
  const durationSeconds = exercise ? restSecondsFor(exercise) : defaultRestSeconds;
  const deadlineMs = last.committedAt + durationSeconds * 1000;
  return last.committedAt <= at && deadlineMs > at ? { deadlineMs, durationSeconds } : null;
}

export interface ActiveSessionContent {
  templateName: string;
  startedAt: number;
  /** False for a finished session being corrected (G9): no set is asked for. */
  active: boolean;
  deload: boolean;
  exercises: SessionExerciseView[];
  loggedWorkingSets: number;
  prescribedWorkingSets: number;
  /** "9 of 15 sets". */
  progressText: string;
  rest: RestState | null;
}

export interface SessionDetailInput {
  session: WorkoutSession;
  exercises: {
    templateExercise: TemplateExercise;
    exercise: ExerciseLibraryEntry | null;
    bodyweight: boolean;
    progression: ProgressionResult;
    sets: SetEntry[];
  }[];
}

export const prescriptionText = ({ workingSets, repRange }: Pick<TemplateExercise, 'workingSets' | 'repRange'>) =>
  `${workingSets} × ${repRange.min === repRange.max ? repRange.min : `${repRange.min}–${repRange.max}`}`;

/** The name of the next set of `type`, given the sets logged before it. */
export function setLabel(type: SetType, before: readonly { type: SetType }[], workingSets: number): string {
  const position = before.filter((set) => set.type === type).length + 1;
  if (type === 'warmup') return `Warmup ${position}`;
  return position <= workingSets ? `Set ${position}` : 'Extra set';
}

export function buildActiveSession(detail: SessionDetailInput, rest: RestState | null): ActiveSessionContent {
  const { session } = detail;
  const exercises = detail.exercises.map(({ templateExercise, exercise, bodyweight, progression, sets }): SessionExerciseView => {
    const { workingSets } = templateExercise;
    const ordered = [...sets].sort((a, b) => a.index - b.index);
    const working = ordered.filter((set) => set.type === 'working');
    return {
      templateExerciseId: templateExercise.id, exerciseId: templateExercise.exerciseId,
      name: exercise?.name ?? templateExercise.exerciseId, bodyweight,
      prescriptionText: prescriptionText(templateExercise),
      progressText: `${Math.min(working.length, workingSets)} of ${workingSets} sets`,
      setsText: working.map((set) => formatSet(set.loadKg, set.reps)).join(', '),
      workingSets, complete: working.length >= workingSets,
      incrementKg: templateExercise.incrementKg, repRange: templateExercise.repRange,
      restSeconds: restSecondsFor(templateExercise),
      reasonLine: progression.loadReset?.reasonLine ?? null,
      sets: ordered.map((set, index) => ({
        id: set.id, label: setLabel(set.type, ordered.slice(0, index), workingSets), type: set.type,
        loadKg: set.loadKg, reps: set.reps, committedAt: set.committedAt,
      })),
      recommendedSets: progression.recommendedSets, lastSets: progression.lastSets,
    };
  });
  const prescribed = exercises.reduce((sum, exercise) => sum + exercise.workingSets, 0);
  const logged = exercises.reduce((sum, { sets, workingSets }) => sum + Math.min(sets.filter((set) => set.type === 'working').length, workingSets), 0);
  return {
    templateName: session.prescription.templateName, startedAt: session.startedAt, active: session.endedAt === null, deload: session.deload,
    exercises, loggedWorkingSets: logged, prescribedWorkingSets: prescribed, progressText: `${logged} of ${prescribed} sets`, rest,
  };
}
