import type { z } from 'zod';
import type { SqlConnection } from '@/lib/persistence';

/** PLAN-1. Array order is the PLAN-5 priority. */
export const planChangeKinds = ['kcal', 'deload', 'frequency', 'protein'] as const;
export type PlanChangeKind = typeof planChangeKinds[number];
/** Deload has no direction (PLAN-9). */
export type PlanChangeDirection = 'up' | 'down' | null;
export type PlanChangeState = 'proposed' | 'applied' | 'declined' | 'superseded' | 'reverted';

/** PlanState fields a user edit or a later version can touch. `deload` is the program's Deload state. */
export type PlanChangeField = 'goal' | 'ratePreset' | 'kcalTarget' | 'proteinFloorG' | 'weeklySessionTarget' | 'deload';

/** JSON values fixed when the change is proposed: a number for target kinds, sessions N (or null = none) for Deload. */
export type PlanChangeValue = number | null;

export interface PlanChangeCandidate<Snapshot = unknown> {
  direction: PlanChangeDirection;
  before: PlanChangeValue;
  after: PlanChangeValue;
  /** Frozen Evidence Snapshot: aggregates only, no references to rows that can be deleted (PLAN-11). */
  snapshot: Snapshot;
}
export type PlanChangeEvaluation<Snapshot = unknown> =
  | { status: 'candidate'; candidate: PlanChangeCandidate<Snapshot> }
  /** `reason` is a stable code, never prose. */
  | { status: 'noFire'; reason: string };

export interface PlanChangeRecord<Snapshot = unknown> extends PlanChangeCandidate<Snapshot> {
  /** The user-facing #n. */
  number: number;
  kind: PlanChangeKind;
  state: PlanChangeState;
  createdAt: number;
  resolvedAt: number | null;
  appliedAt: number | null;
  supersededBy: 'nextReview' | 'userEdit' | null;
}

/** Deterministic, offline (PLAN-2, PLAN-4). Slice 11 shows the same text as its fallback. */
export interface PlanChangeExplanation {
  /** For example "Weekly target 4 → 3 sessions". */
  title: string;
  beforeText: string;
  afterText: string;
  why: string;
  /** Snapshot figures as label/value rows. `context: true` rows render as "not used in the decision" (TRN-11). */
  evidence: readonly { label: string; value: string; context?: boolean }[];
  effect: string;
  horizon: string;
  howToReverse: string;
}

/** What a kind plugs in. The lifecycle engine in `features/plan` never branches on the kind. */
export interface PlanChangeKindDefinition<Snapshot = unknown> {
  readonly id: PlanChangeKind;
  /** Validates the stored snapshot; include a literal `version` in the shape. */
  readonly snapshotSchema: z.ZodType<Snapshot>;
  /** Fields the change writes: they drive revert eligibility, the revert diff and version diffs. */
  readonly fields: readonly PlanChangeField[];
  /** A *Your edit* version touching any of these supersedes a pending proposal of this kind (PLAN-3). */
  readonly supersededByFields: readonly PlanChangeField[];
  /** Re-evaluates against current data when the slot frees (PLAN-5). Reads through `tx` only; writes nothing. */
  evaluate(tx: SqlConnection, now: number): Promise<PlanChangeEvaluation<Snapshot>>;
  explain(change: PlanChangeRecord<Snapshot>): PlanChangeExplanation;
  /**
   * Plan values that travel with the change but are not a field of their own, written on Apply and restored
   * on Revert: a protein floor change also moves the weight it was calculated from (NUT-11).
   */
  alsoSets?(change: PlanChangeRecord<Snapshot>): { proteinBasisWeightKg?: number };
  /**
   * False when current data no longer allows the stored value, for example a kcal target under a floor that has
   * risen since (NUT-8). Apply then withdraws the change and evaluates the kind again. Defaults to true.
   */
  canApply?(tx: SqlConnection, change: PlanChangeRecord<Snapshot>, now: number): Promise<boolean>;
  /** False hides Revert early, for example once a Deload has ended. Defaults to true. */
  canRevert?(tx: SqlConnection, change: PlanChangeRecord<Snapshot>, now: number): Promise<boolean>;
  /**
   * The value Revert restores for the kind's own field, when current data no longer allows the earlier one: a kcal
   * target stops at the floor (PLAN-8, NUT-8). Runs only when `canRevert` holds. Defaults to `value`.
   */
  revertTo?(tx: SqlConnection, value: number, now: number): Promise<number>;
}

export type PlanChangeReviewOutcome =
  | { kind: PlanChangeKind; outcome: 'proposed' | 'held' | 'suppressed'; number: number | null }
  | { kind: PlanChangeKind; outcome: 'noFire'; reason: string };

export interface PlanChangeReviewInput { kind: PlanChangeKind; evaluation: PlanChangeEvaluation }
