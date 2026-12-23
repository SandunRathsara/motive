import { trainingVerificationScenarios } from '@/features/workouts/verification';
import { coachVerificationScenarios } from '@/features/coach/verification';
import { foodVerificationScenarios, seedFoodEntries } from '@/features/food/verification';
import { createNutritionScenarios } from '@/features/nutrition/verification';
import { safetyScenarios } from '@/features/safety/verification';
import type { VerificationScenario } from '@/lib/contracts/verification-scenario';

/** One line per slice: `...<domain>VerificationScenarios` from `features/<domain>/verification.ts`. */
export const verificationScenarios: readonly VerificationScenario[] = [
  ...trainingVerificationScenarios,
  ...safetyScenarios,
  ...foodVerificationScenarios,
  ...createNutritionScenarios(seedFoodEntries),
  ...coachVerificationScenarios,
];
