import { trainingVerificationScenarios } from '@/features/workouts/verification';
import { safetyScenarios } from '@/features/safety/verification';
import type { VerificationScenario } from '@/lib/contracts/verification-scenario';

/** One line per slice: `...<domain>VerificationScenarios` from `features/<domain>/verification.ts`. */
export const verificationScenarios: readonly VerificationScenario[] = [
  ...trainingVerificationScenarios,
  ...safetyScenarios,
];
