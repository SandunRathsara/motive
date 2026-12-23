import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { RecordNotReadyError, requireRecord } from '@/lib/persistence';
import { weightWatchIdle, weightWatchSettled } from './weight-watch';

/**
 * Escalations and episodes live in the record database, which the eraser deletes as a whole. The eraser blocks new
 * writes first; this waits for a running weight evaluation and drains any commit already in the queue.
 */
export const safetyEraseParticipant: EraseParticipant = {
  key: 'safety', owner: 'safety',
  async quiesce() {
    await weightWatchSettled();
    let record;
    try { record = requireRecord(); }
    catch (error) {
      // Recovery and interrupted-erase retries may have no open record to drain.
      if (error instanceof RecordNotReadyError) return;
      throw error;
    }
    await record.transaction(async () => {});
  },
  async reset() { await weightWatchSettled(); },
  async isClear() { return weightWatchIdle(); },
};
