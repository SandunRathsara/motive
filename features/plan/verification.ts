import type { SqlConnection } from '@/lib/persistence';
import { planStateSchema, type PlanState } from './plan.schemas';
import { createPlanRepository, planDiff, PlanStoreError } from './services/plan-repository';

/** Building blocks for back-dated seeds (§10b). Fixture code: reachable only from other verification modules. */
export { applyPlanChangeIn, declinePlanChangeIn, revertPlanChangeIn } from './services/plan-change-service';

/** Makes the onboarded plan look `createdAt` old, with fixed values. The app itself never rewrites a Plan Version. */
export async function backdateStartingPlanIn(tx: SqlConnection, createdAt: number, changes: Partial<PlanState> = {}): Promise<PlanState> {
  const { rows } = await createPlanRepository(tx).listVersions();
  if (rows.length !== 1) throw new PlanStoreError('invalidState');
  const snapshot = planStateSchema.parse({ ...rows[0].snapshot, ...changes });
  await tx.run('UPDATE plan_version SET created_at = ?, snapshot_json = ?, diff_json = ? WHERE number = 1',
    [createdAt, JSON.stringify(snapshot), JSON.stringify(planDiff(null, snapshot))]);
  await tx.run('UPDATE starting_estimate SET created_at = ?', [createdAt]);
  return snapshot;
}
