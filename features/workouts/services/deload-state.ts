import type { DeloadState } from '@/lib/contracts/deload';
import type { PlanState } from '@/features/plan';
import type { SqlConnection } from '@/lib/persistence';
import type { WorkoutRepository } from './workout-repository';

/**
 * The Deload that prescribes the next session, or null (TRN-10). A Deload is applied and reverted as a Plan
 * Version; it ends by itself once `deload_completion` records that all its sessions are done.
 */
export async function activeDeload(tx: SqlConnection, plan: PlanState): Promise<DeloadState | null> {
  const deload = plan.deload ?? null;
  if (!deload) return null;
  return await tx.getFirst('SELECT change_number FROM deload_completion WHERE change_number = ?', [deload.changeNumber]) ? null : deload;
}

/**
 * Ends the active Deload after its last session. Sessions done are counted, not stored, so deleting one while
 * the Deload runs gives it back; an ended Deload never restarts.
 */
export async function completeDeloadIfDone(r: WorkoutRepository, tx: SqlConnection, plan: PlanState, now: number): Promise<void> {
  const deload = await activeDeload(tx, plan);
  if (!deload) return;
  const finished = (await r.listSessions({ status: 'finished', startedFromMs: deload.appliedAt })).rows;
  if (finished.filter((session) => session.deload && session.completed).length < deload.sessions) return;
  await tx.run('INSERT INTO deload_completion (change_number, sessions, completed_at) VALUES (?, ?, ?)', [deload.changeNumber, deload.sessions, now]);
}
