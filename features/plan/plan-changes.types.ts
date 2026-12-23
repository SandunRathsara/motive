import type { PlanChangeExplanation, PlanChangeRecord } from '@/lib/contracts/plan-change';
import type { PlanVersion } from './plan.schemas';

export type ExplainedPlanChange = { change: PlanChangeRecord; explanation: PlanChangeExplanation };
export type PlanChangeDetail = ExplainedPlanChange & { revertible: boolean };
export interface PlanScreenData {
  /** Newest first. */
  versions: readonly PlanVersion[];
  /** Newest first, every state. */
  changes: readonly ExplainedPlanChange[];
  /** Numbers of applied changes that can be reverted now (PLAN-8). */
  revertible: readonly number[];
  /** Plan Changes that couldn't be read: skipped and counted, never dropped silently (DATA-6). */
  skippedCount: number;
}
