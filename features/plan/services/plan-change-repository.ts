import type { PlanChangeRecord } from '@/lib/contracts/plan-change';
import { parseRows, type SqlConnection } from '@/lib/persistence';
import { planChangeHoldRowSchema, planChangeRowSchema } from '../plan-changes.schemas';
import type { LifecycleState } from '../plan-changes.core';
import { assertPlanWritesAllowed, PlanStoreError } from './plan-repository';

export async function listHolds(tx: SqlConnection) {
  try { return parseRows(planChangeHoldRowSchema, await tx.getAll('SELECT * FROM plan_change_hold ORDER BY kind')); }
  catch { throw new PlanStoreError('readFailed'); }
}

export async function loadLifecycle(tx: SqlConnection): Promise<LifecycleState & { skippedCount: number }> {
  try {
    const changes = parseRows(planChangeRowSchema, await tx.getAll('SELECT * FROM plan_change ORDER BY number DESC'));
    const held = await listHolds(tx);
    const last = await tx.getFirst<{ number: number | null }>('SELECT MAX(number) AS number FROM plan_change');
    return {
      changes: changes.rows, held: held.rows.map((row) => row.kind), lastNumber: last?.number ?? 0,
      skippedCount: changes.skippedCount + held.skippedCount,
    };
  } catch { throw new PlanStoreError('readFailed'); }
}

/** Writes the difference between two states. Resolved rows go first so the one-pending index never sees two. */
export async function saveLifecycle(tx: SqlConnection, before: LifecycleState, after: LifecycleState, now: number): Promise<void> {
  assertPlanWritesAllowed();
  const known = new Map(before.changes.map((change) => [change.number, change]));
  const added: PlanChangeRecord[] = [];
  try {
    for (const change of after.changes) {
      const previous = known.get(change.number);
      if (!previous) added.push(change);
      else if (previous !== change) {
        await tx.run('UPDATE plan_change SET state = ?, resolved_at = ?, applied_at = ?, superseded_by = ? WHERE number = ?',
          [change.state, change.resolvedAt, change.appliedAt, change.supersededBy, change.number]);
      }
    }
    for (const change of added) {
      await tx.run(
        `INSERT INTO plan_change (number, kind, direction, state, before_value, after_value, snapshot_json, created_at, resolved_at, applied_at, superseded_by)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [change.number, change.kind, change.direction, change.state, change.before, change.after, JSON.stringify(change.snapshot),
          change.createdAt, change.resolvedAt, change.appliedAt, change.supersededBy],
      );
    }
    for (const kind of before.held) if (!after.held.includes(kind)) await tx.run('DELETE FROM plan_change_hold WHERE kind = ?', [kind]);
    for (const kind of after.held) if (!before.held.includes(kind)) await tx.run('INSERT INTO plan_change_hold (kind, held_at) VALUES (?, ?)', [kind, now]);
  } catch { throw new PlanStoreError('writeFailed'); }
  assertPlanWritesAllowed();
}
