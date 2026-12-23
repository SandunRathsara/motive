import type { PlanChangeKind } from '@/lib/contracts/plan-change';
import { queryClient } from '@/lib/query/client';
import type { ExplainedPlanChange } from './plan-changes.types';
import { planChangeService } from './services/plan-change-service';

export type { ExplainedPlanChange } from './plan-changes.types';
export { registerPlanChangeKinds } from './services/plan-change-registry';
export { submitReviewIn, withdrawPendingIn } from './services/plan-change-lifecycle';
export { usePlanChange } from './hooks/usePlanChange';

/**
 * Call after the transaction that used `submitReviewIn` commits. A Plan Version is read by training,
 * nutrition and Today, which this feature must not import, so every query is marked stale; only the
 * mounted ones refetch, from the local record.
 */
export function notifyPlanChangesCommitted(): void { void queryClient.invalidateQueries(); }

export async function getPlanChange(number: number): Promise<ExplainedPlanChange | null> {
  const detail = await planChangeService.byNumber(number);
  return detail && { change: detail.change, explanation: detail.explanation };
}
/** Newest first, every state. */
export const listPlanChanges = (filter?: { kinds?: readonly PlanChangeKind[] }): Promise<ExplainedPlanChange[]> => planChangeService.list(filter);
