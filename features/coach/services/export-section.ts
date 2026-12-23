import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { createCoachRepository } from './coach-repository';

/** Chat history (DATA-4). The last Coaching Context is never persisted, so it is never exported (PHR-1). */
export const coachExportSection: ExportSection = {
  key: 'coach', version: 1, owner: 'coach', tables: ['coach_thread', 'coach_message'],
  async read(tx) {
    const repository = createCoachRepository(tx);
    const threads = await repository.listThreads();
    const messages = await repository.listMessages();
    return {
      records: [
        ...threads.rows.map(({ createdAt, closedAt, ...thread }) => ({
          recordType: 'thread' as const, ...thread, createdAt: toIsoWithOffset(createdAt), closedAt: closedAt === null ? null : toIsoWithOffset(closedAt),
        })),
        ...messages.rows.map(({ createdAt, ...message }) => ({ recordType: 'message' as const, ...message, createdAt: toIsoWithOffset(createdAt) })),
      ],
      skippedCount: threads.skippedCount + messages.skippedCount,
    };
  },
};
