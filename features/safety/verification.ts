import { createHealthRepository } from '@/features/health/verification';
import type { VerificationScenario } from '@/lib/contracts/verification-scenario';
import { weightSeed } from './safety.seed';
import { applyDataCondition } from './services/safety-service';

/**
 * §10b Safety scenarios. Weight scenarios write weigh-ins only: the real rule raises the card on the next open or
 * return to the foreground, so the evidence covers the rule and not just the card.
 */
const weightScenario = (id: string, title: string, seed: Parameters<typeof weightSeed>[1]): VerificationScenario => ({
  id, title, group: 'safety',
  load: (tx, now) => createHealthRepository(tx).upsertSamples(weightSeed(now, seed)),
});

export const safetyScenarios: readonly VerificationScenario[] = [
  weightScenario('safety-weight-loss', 'Weight down 4% in 14 days: card after reopening', { currentKg: 76.8 }),
  weightScenario('safety-weight-gain', 'Weight up 4% in 14 days: card after reopening', { currentKg: 83.2 }),
  weightScenario('safety-weight-sparse', 'Weight down 4% on 5 weigh-ins: no card', { currentKg: 76.8, weighInDays: 5 }),
  {
    id: 'safety-two-cards', title: 'Under-Floor and weight cards together: weight first', group: 'safety',
    async load(tx, now) {
      await createHealthRepository(tx).upsertSamples(weightSeed(now, { currentKg: 76.8 }));
      await applyDataCondition(tx, 'suddenWeightChange', { raised: true, parameters: { deltaKg: -3.2, deltaPct: -4 } }, now);
      await applyDataCondition(tx, 'sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1750 } }, now);
    },
  },
];
