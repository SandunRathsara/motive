import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { createProfileRepository } from './profile-repository';

/** v2: `age` is the age at export; `recordedAge` and `ageRecordedAt` are what is stored. */
export const profileExportSection: ExportSection = {
  key: 'profile', version: 2, owner: 'profile', tables: ['profile'],
  async read(tx) {
    const result = await createProfileRepository(tx).read();
    return { records: result.rows.map(({ createdAt, ageRecordedAt, weightOrigin, ...profile }) => ({
      ...profile, ageRecordedAt: toIsoWithOffset(ageRecordedAt), createdAt: toIsoWithOffset(createdAt),
      weightOrigin: weightOrigin.kind === 'typed' ? weightOrigin : { ...weightOrigin, sampleTime: toIsoWithOffset(weightOrigin.sampleTime) },
    })), skippedCount: result.skippedCount };
  },
};
