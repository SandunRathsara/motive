import type { HealthSampleDto } from '@/features/health';

const DAY = 86_400_000;
const seedDays = 21;
const seedUuid = (daysAgo: number) => `00000000-0000-4000-8000-00005afe00${String(daysAgo).padStart(2, '0')}`;
export const weightSeedUuids: readonly string[] = Array.from({ length: seedDays }, (_, daysAgo) => seedUuid(daysAgo));

/**
 * Synthetic daily weigh-ins for the last 21 days: 80.0 kg through day t−14, then `currentKg`. `weighInDays` keeps only
 * the newest days of the recent window. Verification and test code only.
 */
export function weightSeed(now: number, { currentKg, weighInDays = 14 }: { currentKg: number; weighInDays?: number }): HealthSampleDto[] {
  return weightSeedUuids.flatMap((uuid, daysAgo): HealthSampleDto[] => daysAgo < 14 && daysAgo >= weighInDays ? [] : [{
    uuid, type: 'bodyMass', value: daysAgo < 14 ? currentKg : 80, unit: 'kg',
    startMs: now - daysAgo * DAY, endMs: now - daysAgo * DAY,
    source: { bundleId: 'dev.motive.verification', name: 'Verification seed' }, sourceRevision: {}, device: null, userEntered: false,
  }]);
}
