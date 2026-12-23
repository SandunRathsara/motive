import {
  planChangeKinds, type PlanChangeDirection, type PlanChangeEvaluation, type PlanChangeField, type PlanChangeKind, type PlanChangeRecord, type PlanChangeReviewInput,
} from '@/lib/contracts/plan-change';
import type { PlanVersion } from './plan.schemas';

/**
 * The Plan Change lifecycle (PLAN-3, 5, 8, 9): pure, deterministic and kind-independent. The service loads a
 * {@link LifecycleState}, applies events and writes the difference in one transaction.
 */
const DAY = 86_400_000;
export const suppressionMs = 14 * DAY;
export const revertWindowMs = 7 * DAY;

export interface LifecycleState {
  /** Highest #n ever used, unreadable rows included, so a number is never reused. */
  lastNumber: number;
  /** Every Plan Change, any order. At most one is `proposed`. */
  changes: readonly PlanChangeRecord[];
  /** Kinds waiting for the slot. Values aren't kept: they are re-evaluated when it frees (PLAN-5). */
  held: readonly PlanChangeKind[];
}

export type LifecycleEvent =
  /** A review evaluated these kinds. Eligible candidates are held; the caller then fills the slot. */
  | { type: 'review'; inputs: readonly PlanChangeReviewInput[] }
  /** The slot is free and this held kind was evaluated against current data. */
  | { type: 'offer'; kind: PlanChangeKind; evaluation: PlanChangeEvaluation }
  | { type: 'apply' | 'notNow' | 'revert'; number: number }
  /** The user changed a field that these kinds propose (PLAN-3). */
  | { type: 'userEdit'; kinds: readonly PlanChangeKind[] };

/** The change is no longer in a state that allows the action, for example a second tap on Apply. */
export class PlanChangeError extends Error {
  constructor(readonly code: 'notPending' | 'notRevertible') { super(code); this.name = 'PlanChangeError'; }
}

export const pendingChange = (state: LifecycleState): PlanChangeRecord | null => state.changes.find((change) => change.state === 'proposed') ?? null;

/** Not now and Revert suppress the same kind and direction for 14 days (PLAN-9); null for every other state. */
export function suppressedUntil(change: Pick<PlanChangeRecord, 'state' | 'resolvedAt'>): number | null {
  return (change.state === 'declined' || change.state === 'reverted') && change.resolvedAt !== null ? change.resolvedAt + suppressionMs : null;
}

export function isSuppressed(state: LifecycleState, kind: PlanChangeKind, direction: PlanChangeDirection, now: number): boolean {
  return state.changes.some((change) => change.kind === kind && change.direction === direction && (suppressedUntil(change) ?? 0) > now);
}

/** The next held kind to re-evaluate, by PLAN-5 priority; null while the slot is taken or nothing waits. */
export function nextHeld(state: LifecycleState, skip: readonly PlanChangeKind[] = []): PlanChangeKind | null {
  if (pendingChange(state)) return null;
  return planChangeKinds.find((kind) => state.held.includes(kind) && !skip.includes(kind)) ?? null;
}

const replace = (state: LifecycleState, change: PlanChangeRecord, patch: Partial<PlanChangeRecord>): LifecycleState =>
  ({ ...state, changes: state.changes.map((other) => (other === change ? { ...change, ...patch } : other)) });

function supersede(state: LifecycleState, kinds: readonly PlanChangeKind[], supersededBy: 'nextReview' | 'userEdit', now: number): LifecycleState {
  const pending = pendingChange(state);
  return pending && kinds.includes(pending.kind) ? replace(state, pending, { state: 'superseded', supersededBy, resolvedAt: now }) : state;
}

/** Returns the same reference when nothing changes; throws {@link PlanChangeError} when the action isn't allowed. */
export function transition(state: LifecycleState, event: LifecycleEvent, now: number): LifecycleState {
  switch (event.type) {
    case 'review': {
      const reviewed = event.inputs.map((input) => input.kind);
      const eligible = event.inputs.flatMap(({ kind, evaluation }) =>
        (evaluation.status === 'candidate' && !isSuppressed(state, kind, evaluation.candidate.direction, now) ? [kind] : []));
      return { ...supersede(state, reviewed, 'nextReview', now), held: [...state.held.filter((kind) => !reviewed.includes(kind)), ...eligible] };
    }
    case 'offer': {
      if (pendingChange(state)) return state;
      const next = { ...state, held: state.held.filter((kind) => kind !== event.kind) };
      if (event.evaluation.status !== 'candidate' || isSuppressed(state, event.kind, event.evaluation.candidate.direction, now)) return next;
      const { direction, before, after, snapshot } = event.evaluation.candidate;
      const number = state.lastNumber + 1;
      return {
        ...next, lastNumber: number,
        changes: [...state.changes, {
          number, kind: event.kind, direction, state: 'proposed', before, after, snapshot,
          createdAt: now, resolvedAt: null, appliedAt: null, supersededBy: null,
        }],
      };
    }
    case 'apply': case 'notNow': {
      const pending = pendingChange(state);
      if (!pending || pending.number !== event.number) throw new PlanChangeError('notPending');
      return replace(state, pending, event.type === 'apply' ? { state: 'applied', appliedAt: now, resolvedAt: now } : { state: 'declined', resolvedAt: now });
    }
    case 'revert': {
      const applied = state.changes.find((change) => change.number === event.number && change.state === 'applied');
      if (!applied) throw new PlanChangeError('notRevertible');
      return replace(state, applied, { state: 'reverted', resolvedAt: now });
    }
    case 'userEdit': return supersede(state, event.kinds, 'userEdit', now);
  }
}

export const versionOfChange = (versions: readonly PlanVersion[], number: number): PlanVersion | null =>
  versions.find((version) => version.source === 'Plan Change' && version.sourceRef === number) ?? null;

/** PLAN-8: 7 days after Apply, or until a later Plan Version changes one of the same fields. */
export function isRevertible(change: PlanChangeRecord, versions: readonly PlanVersion[], fields: readonly PlanChangeField[], now: number): boolean {
  if (change.state !== 'applied' || change.appliedAt === null || now >= change.appliedAt + revertWindowMs) return false;
  const applied = versionOfChange(versions, change.number);
  return applied !== null && !versions.some((version) => version.number > applied.number && fields.some((field) => version.diff[field] !== undefined));
}
