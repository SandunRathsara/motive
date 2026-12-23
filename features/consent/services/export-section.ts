import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { createConsentRepository } from './consent-repository';

/** The full history, oldest first: what was agreed to, and when it was granted or revoked. */
export const consentExportSection: ExportSection = {
  key: 'consents', version: 1, owner: 'consent', tables: ['consent'],
  async read(tx) {
    const { rows, skippedCount } = await createConsentRepository(tx).list();
    return {
      records: rows.map((row) => ({
        ...row, grantedAt: toIsoWithOffset(row.grantedAt), revokedAt: row.revokedAt === null ? null : toIsoWithOffset(row.revokedAt),
      })),
      skippedCount,
    };
  },
};
