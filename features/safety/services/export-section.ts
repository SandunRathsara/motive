import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { createSafetyRepository } from './safety-repository';

const iso = (time: number | null) => time === null ? null : toIsoWithOffset(time);

/** SAFE-8, DATA-4. Neither record holds message text or a reference to its source. */
export const safetyExportSection: ExportSection = {
  key: 'safety', version: 1, owner: 'safety', tables: ['escalation', 'data_warning_episode'],
  async read(tx) {
    const repository = createSafetyRepository(tx);
    const escalations = await repository.listEscalations();
    const episodes = await repository.listEpisodes();
    return {
      records: [
        ...escalations.rows.map(({ occurredAt, ...row }) => ({ kind: 'escalation' as const, ...row, occurredAt: iso(occurredAt) })),
        ...episodes.rows.map(({ raisedAt, clearedAt, dismissedAt, ...row }) => ({
          kind: 'dataWarningEpisode' as const, ...row, raisedAt: iso(raisedAt), clearedAt: iso(clearedAt), dismissedAt: iso(dismissedAt),
        })),
      ],
      skippedCount: escalations.skippedCount + episodes.skippedCount,
    };
  },
};
