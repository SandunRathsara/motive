import { deviceOffset, type OffsetAt } from '@/lib/utils/time';
import { capitalize, formatDate, formatSet, keptInRecord, plural } from './workouts.format';
import type { ExerciseLibraryEntry, SetEntry, WorkoutSession } from './workouts.schemas';
import type { Loadable } from './workouts.view-models';

/** Every session containing one exercise, across templates (TRN-5). Pure. */

export interface ExerciseHistoryContent {
  exerciseId: string;
  name: string;
  muscleGroupLabel: string;
  sessionCountText: string;
  /** Sets of this exercise that couldn’t be read (DATA-6); null when none. */
  skippedText: string | null;
  sessions: {
    sessionId: string;
    templateName: string;
    dateText: string;
    /** "80 × 9, 80 × 9, 80 × 8". */
    setsText: string;
    warmupText: string | null;
    deload: boolean;
  }[];
}

export type ExerciseHistoryViewModel = Loadable<ExerciseHistoryContent>;

export function buildExerciseHistory(
  exerciseId: string, exercise: ExerciseLibraryEntry | null,
  history: { sessions: readonly { session: WorkoutSession; sets: readonly SetEntry[] }[]; unreadableSets: number }, offsetAt: OffsetAt = deviceOffset,
): ExerciseHistoryContent {
  const { sessions, unreadableSets } = history;
  const join = (sets: readonly SetEntry[]) => sets.map((set) => formatSet(set.loadKg, set.reps)).join(', ');
  return {
    exerciseId, name: exercise?.name ?? exerciseId, muscleGroupLabel: capitalize(exercise?.muscleGroup ?? 'other'),
    sessionCountText: plural(sessions.length, 'session'),
    skippedText: unreadableSets
      ? `${plural(unreadableSets, 'set')} of this exercise couldn’t be read and ${unreadableSets === 1 ? 'was' : 'were'} left out. ${keptInRecord(unreadableSets)}` : null,
    sessions: sessions.map(({ session, sets }) => {
      const ordered = [...sets].sort((a, b) => a.index - b.index);
      const working = ordered.filter((set) => set.type === 'working');
      const warmups = ordered.filter((set) => set.type === 'warmup');
      return {
        sessionId: session.id, templateName: session.prescription.templateName, dateText: formatDate(session.startedAt, offsetAt),
        setsText: working.length ? join(working) : 'Warmups only', warmupText: warmups.length ? `Warmup ${join(warmups)}` : null,
        deload: session.deload,
      };
    }),
  };
}
