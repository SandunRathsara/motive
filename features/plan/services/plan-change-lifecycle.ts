import type { PlanChangeEvaluation, PlanChangeKind, PlanChangeRecord, PlanChangeReviewInput, PlanChangeReviewOutcome } from '@/lib/contracts/plan-change';
import type { SqlConnection } from '@/lib/persistence';
import { nextHeld, pendingChange, transition, type LifecycleState } from '../plan-changes.core';
import type { PlanField } from '../plan.schemas';
import { planChangeKindDefinition, registeredPlanChangeKinds } from './plan-change-registry';
import { loadLifecycle, saveLifecycle } from './plan-change-repository';
import { assertPlanWritesAllowed, PlanStoreError } from './plan-repository';

/** A snapshot its own kind can't read back must never be stored. */
function assertSnapshot(kind: PlanChangeKind, evaluation: PlanChangeEvaluation): PlanChangeEvaluation {
  if (evaluation.status === 'candidate' && !planChangeKindDefinition(kind)?.snapshotSchema.safeParse(evaluation.candidate.snapshot).success) {
    throw new PlanStoreError('invalidState');
  }
  return evaluation;
}

/**
 * Offers the free slot to held kinds in priority order until one still fires (PLAN-5). A kind whose data
 * can't be read keeps its place for the next time, so it can never block Apply or Not now.
 */
export async function fillSlot(tx: SqlConnection, state: LifecycleState, now: number, fresh: ReadonlyMap<PlanChangeKind, PlanChangeEvaluation> = new Map()): Promise<LifecycleState> {
  const failed: PlanChangeKind[] = [];
  let next = state;
  for (let kind = nextHeld(next); kind !== null; kind = nextHeld(next, failed)) {
    let evaluation = fresh.get(kind);
    if (!evaluation) {
      const definition = planChangeKindDefinition(kind);
      try { evaluation = definition ? assertSnapshot(kind, await definition.evaluate(tx, now)) : { status: 'noFire', reason: 'unregistered' }; }
      catch { failed.push(kind); continue; }
    }
    next = transition(next, { type: 'offer', kind, evaluation }, now);
  }
  return next;
}

/** Supersedes a pending change of each reviewed kind, then arbitrates new candidates (PLAN-3, PLAN-5, PLAN-9), inside the caller's transaction. */
export async function submitReviewIn(tx: SqlConnection, inputs: readonly PlanChangeReviewInput[], now: number): Promise<PlanChangeReviewOutcome[]> {
  assertPlanWritesAllowed();
  for (const input of inputs) assertSnapshot(input.kind, input.evaluation);
  const before = await loadLifecycle(tx);
  const fresh = new Map(inputs.map((input) => [input.kind, input.evaluation]));
  const after = await fillSlot(tx, transition(before, { type: 'review', inputs }, now), now, fresh);
  await saveLifecycle(tx, before, after, now);
  return inputs.map(({ kind, evaluation }): PlanChangeReviewOutcome => {
    if (evaluation.status === 'noFire') return { kind, outcome: 'noFire', reason: evaluation.reason };
    if (after.held.includes(kind)) return { kind, outcome: 'held', number: null };
    const proposed = after.changes.find((change) => change.kind === kind && change.number > before.lastNumber);
    return proposed ? { kind, outcome: 'proposed', number: proposed.number } : { kind, outcome: 'suppressed', number: null };
  });
}

/**
 * Called wherever a Plan Version that isn't an applied Plan Change is appended, so no editor needs its own
 * supersession code: each kind declares the fields that make its proposal out of date (PLAN-3).
 */
export async function supersedeByFieldsIn(tx: SqlConnection, changedFields: readonly PlanField[], now: number): Promise<void> {
  const kinds = registeredPlanChangeKinds().filter((kind) => kind.supersededByFields.some((field) => changedFields.includes(field))).map((kind) => kind.id);
  if (!kinds.length) return;
  const before = await loadLifecycle(tx);
  const superseded = transition(before, { type: 'userEdit', kinds }, now);
  if (superseded !== before) await saveLifecycle(tx, before, await fillSlot(tx, superseded, now), now);
}

/**
 * For a user edit that creates no Plan Version (ONB-5): withdraws the pending proposal of `kind` when the edit made
 * it break its own rule, inside the caller's transaction. The caller refreshes the plan queries after the commit.
 */
export async function withdrawPendingIn(tx: SqlConnection, kind: PlanChangeKind, breaksRule: (change: PlanChangeRecord) => boolean, now: number): Promise<void> {
  const before = await loadLifecycle(tx);
  const pending = pendingChange(before);
  if (!pending || pending.kind !== kind || !breaksRule(pending)) return;
  await saveLifecycle(tx, before, await fillSlot(tx, transition(before, { type: 'userEdit', kinds: [kind] }, now), now), now);
}
