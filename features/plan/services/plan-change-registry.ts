import type { PlanChangeKind, PlanChangeKindDefinition } from '@/lib/contracts/plan-change';

/** Static configuration filled at start-up by `features/reviews`; it holds no record data, so delete-all leaves it alone. */
const definitions = new Map<PlanChangeKind, PlanChangeKindDefinition>();

/** Called once by `features/reviews`; the plan feature never imports a kind's owner. */
export function registerPlanChangeKinds(kinds: readonly PlanChangeKindDefinition[]): void {
  for (const kind of kinds) definitions.set(kind.id, kind);
}
export const planChangeKindDefinition = (kind: PlanChangeKind): PlanChangeKindDefinition | null => definitions.get(kind) ?? null;
export const registeredPlanChangeKinds = (): readonly PlanChangeKindDefinition[] => [...definitions.values()];
