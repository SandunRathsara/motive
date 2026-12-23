import type { ExportSection } from '@/lib/contracts/export-section';
import { parseRows } from '@/lib/persistence';
import { toIsoWithOffset } from '@/lib/utils/time';
import { deloadCompletionRowSchema, trainingReviewRowSchema } from '../workouts.plan-changes';
import { createWorkoutRepository } from './workout-repository';

/**
 * Sessions, set entries, the (rebuildable) progression cache, training reviews and finished Deloads. Rest overrides and increments ride in
 * the plan section's Training Program and in each session's prescription snapshot. Health links are derived on
 * read (SIG-9), never stored, so they are not exported. They also cannot be derived here: a section reads
 * through its own transaction connection, while Health's workout reads go through the shared record handle,
 * which queues behind that transaction. The linking inputs (session windows here, cached workouts in the
 * Health signals section) are both exported, so links are reproducible from the export.
 */
export const trainingLogExportSection: ExportSection = {
  key: 'trainingLog', version: 2, owner: 'workouts',
  tables: ['workout_session', 'set_entry', 'progression_cache', 'training_review', 'deload_completion'],
  async read(tx) {
    const repository = createWorkoutRepository(tx);
    const sessions = await repository.listSessions({ order: 'asc' });
    const sets = await repository.listSets();
    const progression = await repository.listProgression();
    const reviews = parseRows(trainingReviewRowSchema, await tx.getAll('SELECT * FROM training_review ORDER BY week_start_day'));
    const deloads = parseRows(deloadCompletionRowSchema, await tx.getAll('SELECT * FROM deload_completion ORDER BY change_number'));
    return {
      records: [
        ...sessions.rows.map(({ startedAt, endedAt, ...session }) => ({
          kind: 'session' as const, ...session,
          startedAt: toIsoWithOffset(startedAt), endedAt: endedAt === null ? null : toIsoWithOffset(endedAt),
        })),
        ...sets.rows.map(({ committedAt, editedAt, ...entry }) => ({
          kind: 'set' as const, ...entry,
          committedAt: toIsoWithOffset(committedAt), editedAt: editedAt === null ? null : toIsoWithOffset(editedAt),
        })),
        ...progression.rows.map(({ updatedAt, ...entry }) => ({
          kind: 'progression' as const, ...entry, updatedAt: toIsoWithOffset(updatedAt),
        })),
        ...reviews.rows.map(({ ranAt, ...review }) => ({ kind: 'trainingReview' as const, ...review, ranAt: toIsoWithOffset(ranAt) })),
        ...deloads.rows.map(({ completedAt, ...deload }) => ({ kind: 'deloadCompletion' as const, ...deload, completedAt: toIsoWithOffset(completedAt) })),
      ],
      skippedCount: sessions.skippedCount + sets.skippedCount + progression.skippedCount + reviews.skippedCount + deloads.skippedCount,
    };
  },
};
