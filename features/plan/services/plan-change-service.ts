import type { PlanChangeKind, PlanChangeKindDefinition, PlanChangeRecord } from '@/lib/contracts/plan-change';
import { logEvent } from '@/lib/logger';
import { requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import type { ExplainedPlanChange, PlanChangeDetail, PlanScreenData } from '../plan-changes.types';
import { isRevertible, PlanChangeError, pendingChange, transition, versionOfChange } from '../plan-changes.core';
import type { PlanChanges, PlanVersion } from '../plan.schemas';
import { fillSlot, submitReviewIn } from './plan-change-lifecycle';
import { planChangeKindDefinition } from './plan-change-registry';
import { loadLifecycle, saveLifecycle } from './plan-change-repository';
import { assertPlanWritesAllowed, createPlanRepository, PlanStoreError } from './plan-repository';
import { appendVersionIn, planStore, type PlanAppendResult } from './plan-store';

function definitionOf(change: PlanChangeRecord): PlanChangeKindDefinition {
  const definition = planChangeKindDefinition(change.kind);
  if (!definition) throw new PlanStoreError('invalidState');
  return definition;
}

/** The snapshot as its own kind reads it, or null when the kind or the stored snapshot can't be read (DATA-6). */
function readable(change: PlanChangeRecord): { definition: PlanChangeKindDefinition; change: PlanChangeRecord } | null {
  const definition = planChangeKindDefinition(change.kind);
  const snapshot = definition?.snapshotSchema.safeParse(change.snapshot);
  return definition && snapshot?.success ? { definition, change: { ...change, snapshot: snapshot.data } } : null;
}
function explain(change: PlanChangeRecord): ExplainedPlanChange | null {
  const entry = readable(change);
  return entry && { change: entry.change, explanation: entry.definition.explain(entry.change) };
}

/** The Plan Version fields an applied change writes, by plan field rather than by kind. */
function planChangesFor(definition: PlanChangeKindDefinition, change: PlanChangeRecord, now: number): PlanChanges {
  const [field] = definition.fields;
  const value = change.after;
  const extra = definition.alsoSets?.(change) ?? {};
  if (value === null || definition.fields.length !== 1) throw new PlanStoreError('invalidState');
  switch (field) {
    case 'deload': return { ...extra, deload: { changeNumber: change.number, sessions: value, appliedAt: now } };
    // The origin keeps "starting estimate" off a target that a rule set.
    case 'kcalTarget': return { ...extra, kcalTarget: value, kcalOrigin: 'planChange' };
    case 'proteinFloorG': return { ...extra, proteinFloorG: value };
    case 'weeklySessionTarget': return { ...extra, weeklySessionTarget: value };
    // No rule changes a Goal or its rate preset (PLAN-1).
    default: throw new PlanStoreError('invalidState');
  }
}

/**
 * The one transaction behind Apply: the state change, the Plan Version and the next held candidate. Null when the
 * kind no longer allows the stored value: the change is superseded and its kind evaluated against current data.
 */
export async function applyPlanChangeIn(tx: SqlConnection, number: number, now: number): Promise<PlanAppendResult | null> {
  assertPlanWritesAllowed();
  const before = await loadLifecycle(tx);
  const applied = transition(before, { type: 'apply', number }, now);
  const entry = readable(applied.changes.find((change) => change.number === number)!);
  if (!entry) throw new PlanStoreError('invalidState');
  if (await entry.definition.canApply?.(tx, entry.change, now) === false) {
    await submitReviewIn(tx, [{ kind: entry.change.kind, evaluation: await entry.definition.evaluate(tx, now) }], now);
    return null;
  }
  await saveLifecycle(tx, before, applied, now);
  const result = await appendVersionIn(tx, { source: 'Plan Change', sourceRef: number }, planChangesFor(entry.definition, entry.change, now), now);
  if (!result.version) throw new PlanStoreError('invalidState');
  await saveLifecycle(tx, applied, await fillSlot(tx, applied, now), now);
  return result;
}

export async function declinePlanChangeIn(tx: SqlConnection, number: number, now: number): Promise<null> {
  assertPlanWritesAllowed();
  const before = await loadLifecycle(tx);
  await saveLifecycle(tx, before, await fillSlot(tx, transition(before, { type: 'notNow', number }, now), now), now);
  return null; // No Plan Version.
}

/** PLAN-8: restores only what the change wrote, keeping other changes made since. A kcal target never lands under the floor. */
export async function revertPlanChangeIn(tx: SqlConnection, number: number, now: number): Promise<PlanAppendResult> {
  assertPlanWritesAllowed();
  const before = await loadLifecycle(tx);
  const change = before.changes.find((candidate) => candidate.number === number);
  const versions = await readVersions(tx);
  if (!change || !await canRevert(tx, change, versions, now)) throw new PlanChangeError('notRevertible');
  // Saved first, so its suppression already counts when the new version frees the slot.
  await saveLifecycle(tx, before, transition(before, { type: 'revert', number }, now), now);
  const restored: PlanChanges = {};
  for (const [field, diff] of Object.entries(versionOfChange(versions, number)!.diff)) Object.assign(restored, { [field]: diff.from });
  if (restored.kcalTarget !== undefined) {
    const kcalTarget = await definitionOf(change).revertTo?.(tx, restored.kcalTarget, now) ?? restored.kcalTarget;
    // A target held at the floor is no longer the starting estimate or the user's own number.
    if (kcalTarget !== restored.kcalTarget) Object.assign(restored, { kcalTarget, kcalOrigin: 'planChange' });
  }
  const result = await appendVersionIn(tx, { source: 'Revert', sourceRef: number }, restored, now);
  if (!result.version) throw new PlanStoreError('invalidState');
  return result;
}

async function readVersions(tx: SqlConnection): Promise<PlanVersion[]> {
  const versions = await createPlanRepository(tx).listVersions();
  if (versions.skippedCount) throw new PlanStoreError('invalidRows', versions.skippedCount);
  return versions.rows;
}

async function canRevert(tx: SqlConnection, change: PlanChangeRecord, versions: readonly PlanVersion[], now: number): Promise<boolean> {
  const entry = readable(change);
  if (!entry || !isRevertible(change, versions, entry.definition.fields, now)) return false;
  return await entry.definition.canRevert?.(tx, entry.change, now) ?? true;
}

export function createPlanChangeService(options: {
  connection?: SqlExecutor;
  now?: () => number;
  /** Test seam: runs inside the transaction after the writes; a throw rolls everything back. */
  beforeCommit?: () => Promise<void>;
} = {}) {
  const now = options.now ?? Date.now;
  const db = () => options.connection ?? requireRecord();

  async function transact<T>(failure: 'readFailed' | 'writeFailed', work: (tx: SqlConnection) => Promise<T>): Promise<T> {
    try { return await Promise.resolve().then(() => db().transaction(work)); }
    catch (error) {
      if (error instanceof PlanStoreError || error instanceof PlanChangeError) throw error;
      throw new PlanStoreError(failure);
    }
  }
  /** Nothing is reported as changed before the commit (DATA-2). */
  async function commit(work: (tx: SqlConnection) => Promise<PlanAppendResult | null>): Promise<PlanAppendResult | null> {
    const result = await transact('writeFailed', async (tx) => {
      const value = await work(tx);
      await options.beforeCommit?.();
      return value;
    });
    if (result) planStore.notifyCommitted(result);
    return result;
  }

  return {
    async apply(number: number): Promise<void> {
      // Thrown after the commit, so the withdrawn change stays withdrawn.
      if (!await commit((tx) => applyPlanChangeIn(tx, number, now()))) throw new PlanChangeError('notPending');
    },
    async notNow(number: number): Promise<void> { await commit((tx) => declinePlanChangeIn(tx, number, now())); },
    async revert(number: number): Promise<void> { await commit((tx) => revertPlanChangeIn(tx, number, now())); },

    /** The one pending change, for Today's slot (TODAY-2). */
    pending: () => transact('readFailed', async (tx): Promise<ExplainedPlanChange | null> => {
      const pending = pendingChange(await loadLifecycle(tx));
      return pending && explain(pending);
    }),
    /** Newest first, every state. */
    list: (filter: { kinds?: readonly PlanChangeKind[] } = {}) => transact('readFailed', async (tx): Promise<ExplainedPlanChange[]> => {
      const { changes } = await loadLifecycle(tx);
      return changes.filter((change) => !filter.kinds || filter.kinds.includes(change.kind)).flatMap((change) => explain(change) ?? []);
    }),
    byNumber: (number: number) => transact('readFailed', async (tx): Promise<PlanChangeDetail | null> => {
      const change = (await loadLifecycle(tx)).changes.find((candidate) => candidate.number === number);
      const explained = change && explain(change);
      return explained ? { ...explained, revertible: await canRevert(tx, explained.change, await readVersions(tx), now()) } : null;
    }),
    screen: () => transact('readFailed', async (tx): Promise<PlanScreenData> => {
      const versions = await readVersions(tx);
      const { changes, skippedCount } = await loadLifecycle(tx);
      const explained = changes.flatMap((change) => explain(change) ?? []);
      const revertible: number[] = [];
      for (const { change } of explained) if (await canRevert(tx, change, versions, now())) revertible.push(change.number);
      const unreadable = changes.length - explained.length;
      if (unreadable) logEvent('rows_skipped', { count: unreadable });
      return { versions, changes: explained, revertible, skippedCount: skippedCount + unreadable };
    }),
  };
}
export type PlanChangeService = ReturnType<typeof createPlanChangeService>;
export const planChangeService = createPlanChangeService();
