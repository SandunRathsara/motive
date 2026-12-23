import { getHealthSync } from '@/features/health';
import { createHealthRepository } from '@/features/health/verification';
import { dataWarningSignIds, textWarningSignIds } from '@/lib/contracts/warning-signs';
import { requireRecord } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { dataCard, regionProblems, textCard } from '../safety.catalogue';
import { safetyFixtures, safetyFixturesVersion } from '../safety.fixtures';
import { matchWarningSigns } from '../safety.matcher';
import { emergencyRegion, type EmergencyRegion } from '../safety.region';
import { weightSeed, weightSeedUuids } from '../safety.seed';
import type { SafetyFixtureFailure, SafetyFixtureReport, SafetyGalleryItem } from '../safety.types';
import { evaluateWeightChange } from './weight-watch';

/** Verification build only: load it through load-verification-tools.ts, never with a static import. */
export function runSafetyFixtures(region: EmergencyRegion | null = emergencyRegion): SafetyFixtureReport {
  const failures = safetyFixtures.flatMap(({ text, expected }): SafetyFixtureFailure[] => {
    const match = matchWarningSigns(text);
    const actual = match.status === 'matched' ? match.primary : null;
    return actual === expected ? [] : [{ text, expected: expected ?? 'no match', actual: actual ?? 'no match' }];
  });
  const problems = regionProblems(region);
  const numbers = [region?.emergency, region?.crisis].flatMap((entry) => entry ? [`${entry.number} (checked ${entry.checkedOn})`] : []);
  return {
    passed: failures.length === 0 && problems.length === 0,
    fixtureSummary: `${safetyFixtures.length - failures.length} of ${safetyFixtures.length} fixtures passed (set ${safetyFixturesVersion})`,
    failures, regionProblems: problems,
    regionSummary: region ? [region.country, ...numbers].join(' · ') : null,
  };
}

/** Every card variant, plus the wording used while no region is set. */
export function safetyGalleryItems(): SafetyGalleryItem[] {
  return [
    ...textWarningSignIds.flatMap((sign) => (['chatMatcher', 'foodText'] as const).map((source) => ({
      key: `${sign}-${source}`, title: `${sign} · ${source === 'foodText' ? 'food' : 'chat'}`, card: textCard(sign, source),
    }))),
    { key: 'weight-loss', title: 'suddenWeightChange · loss', card: dataCard('suddenWeightChange', { deltaKg: -3.2, deltaPct: -4 }) },
    { key: 'weight-gain', title: 'suddenWeightChange · gain', card: dataCard('suddenWeightChange', { deltaKg: 3.2, deltaPct: 4 }) },
    { key: 'under-floor', title: 'sustainedUnderFloor', card: dataCard('sustainedUnderFloor', { floorKcal: 1750 }) },
    ...dataWarningSignIds.map((sign) => ({ key: `${sign}-no-figures`, title: `${sign} · figures unreadable`, card: dataCard(sign, null) })),
    ...(['chestPain', 'selfHarm'] as const).map((sign) => ({ key: `${sign}-no-region`, title: `${sign} · no region set`, card: textCard(sign, 'chatMatcher', null) })),
  ];
}

async function changeWeights(write: (repository: ReturnType<typeof createHealthRepository>) => Promise<void>): Promise<void> {
  await requireRecord().transaction((tx) => write(createHealthRepository(tx)));
  await evaluateWeightChange(getHealthSync());
  await queryClient.invalidateQueries();
}
export const seedWeightChange = (now: number) => changeWeights((repository) => repository.upsertSamples(weightSeed(now, { currentKg: 76.8 })));
/** Removes only the seeded weigh-ins, so the condition clears the way it would after a Health deletion. */
export const clearWeightSeed = () => changeWeights((repository) => repository.deleteByUuids('bodyMass', weightSeedUuids));
