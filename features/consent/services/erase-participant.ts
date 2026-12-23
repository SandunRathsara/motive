import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { RecordNotReadyError, requireRecord } from '@/lib/persistence';

/**
 * Consent rows go with the record database. This only drains a commit already in flight. Change listeners are
 * module wiring, not data: they stay, so a revoke still stops sends in the record created afterwards.
 */
export const consentEraseParticipant: EraseParticipant = {
  key: 'consent', owner: 'consent',
  async quiesce() {
    let record;
    try { record = requireRecord(); }
    catch (error) {
      // Recovery and interrupted-erase retries may have no open record to drain.
      if (error instanceof RecordNotReadyError) return;
      throw error;
    }
    await record.transaction(async () => {});
  },
  async reset() {},
  async isClear() { return true; },
};
