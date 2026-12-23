import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { suppressedUntil } from '../plan-changes.core';
import { listHolds, loadLifecycle } from './plan-change-repository';
import { createPlanRepository } from './plan-repository';

const isoOrNull = (value: number | null) => (value === null ? null : toIsoWithOffset(value));

export const planExportSection = {
  key: 'plan', version: 2, owner: 'plan', tables: ['plan_version', 'starting_estimate', 'plan_change', 'plan_change_hold'],
  async read(tx) {
    const repository = createPlanRepository(tx);
    const versions = await repository.listVersions();
    const estimates = await repository.readStartingEstimate();
    const lifecycle = await loadLifecycle(tx);
    const holds = await listHolds(tx);
    return { records: [
      ...estimates.rows.map(({ createdAt, ...estimate }) => ({ kind: 'startingEstimate' as const, ...estimate, createdAt: toIsoWithOffset(createdAt) })),
      ...versions.rows.map(({ createdAt, ...version }) => ({ kind: 'planVersion' as const, ...version, createdAt: toIsoWithOffset(createdAt) })),
      // Each declined or reverted change carries its suppression window (PLAN-9).
      ...lifecycle.changes.map(({ kind, createdAt, resolvedAt, appliedAt, ...change }) => ({
        kind: 'planChange' as const, ...change, changeKind: kind, createdAt: toIsoWithOffset(createdAt), resolvedAt: isoOrNull(resolvedAt),
        appliedAt: isoOrNull(appliedAt), suppressedUntil: isoOrNull(suppressedUntil({ state: change.state, resolvedAt })),
      })),
      ...holds.rows.map(({ kind, heldAt }) => ({ kind: 'heldPlanChange' as const, changeKind: kind, heldAt: toIsoWithOffset(heldAt) })),
    ], skippedCount: versions.skippedCount + estimates.skippedCount + lifecycle.skippedCount };
  },
} satisfies ExportSection;
