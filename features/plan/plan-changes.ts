import type { PlanChangeExplanation, PlanChangeKind, PlanChangeKindDefinition, PlanChangeRecord, PlanChangeReviewInput, PlanChangeReviewOutcome } from '@/lib/contracts/plan-change';
import { notBuilt } from '@/lib/contracts/not-built';
import type { SqlConnection } from '@/lib/persistence';

// CONTRACT STUB (slice 6 replaces the bodies; signatures are pinned for slices 10 and 11).
/** Called once by `features/reviews`; the plan feature never imports a kind's owner. */
export const registerPlanChangeKinds = (_kinds: readonly PlanChangeKindDefinition<never>[]): void => notBuilt('plan.registerKinds');
/** Supersedes a pending change of each reviewed kind, then arbitrates new candidates (PLAN-3, PLAN-5, PLAN-9), inside the caller's transaction. */
export const submitReviewIn = (_tx: SqlConnection, _inputs: readonly PlanChangeReviewInput[], _now: number): Promise<PlanChangeReviewOutcome[]> => notBuilt('plan.submitReviewIn');
/** Call after the transaction that used `submitReviewIn` commits: invalidates Query and notifies. */
export const notifyPlanChangesCommitted = (): void => notBuilt('plan.notifyPlanChangesCommitted');
export type ExplainedPlanChange = { change: PlanChangeRecord; explanation: PlanChangeExplanation };
export const getPlanChange = (_number: number): Promise<ExplainedPlanChange | null> => notBuilt('plan.getPlanChange');
/** Newest first, every state. */
export const listPlanChanges = (_filter?: { kinds?: readonly PlanChangeKind[] }): Promise<ExplainedPlanChange[]> => notBuilt('plan.listPlanChanges');
export const usePlanChange = (_number: number | null): { status: 'loading' | 'error' | 'ready'; value: ExplainedPlanChange | null } => notBuilt('plan.usePlanChange');
