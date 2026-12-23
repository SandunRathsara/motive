import type { SqlConnection } from '@/lib/persistence';

/**
 * A back-dated record seed for the verification build (§10b). Only `features/verification` may import
 * scenario modules, and only behind the build-time variant test in `verification.gate.ts`. Loads only into an
 * onboarded record with no other data; the loader owns the transaction, that check and the Query reset.
 */
export interface VerificationScenario {
  readonly id: string;
  readonly title: string;
  readonly group: 'training' | 'safety' | 'food' | 'nutrition' | 'coach';
  load(tx: SqlConnection, now: number): Promise<void>;
}

/**
 * Writes one confirmed Food Entry with one item per input, through the food feature's own tables. `null` seeds
 * an unknown nutrient. The food feature implements it; scenarios of other features receive it as a parameter.
 */
export type SeedFoodEntries = (
  tx: SqlConnection,
  entries: readonly { mealTime: number; name: string; kcal: number | null; proteinG: number | null }[],
) => Promise<void>;
