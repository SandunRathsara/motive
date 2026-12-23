import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { RecordNotReadyError, requireRecord } from '@/lib/persistence';
import { useLastCoachingContext } from '@/store/last-coaching-context';
import { coachService } from './coach';

/** Chat rows go with the record database. The in-flight request and the last Coaching Context live in memory only. */
export const coachEraseParticipant: EraseParticipant = {
  key: 'coach', owner: 'coach',
  async quiesce() {
    await coachService.shutDown();
    let record;
    try { record = requireRecord(); }
    catch (error) {
      // Recovery and interrupted-erase retries may have no open record to drain.
      if (error instanceof RecordNotReadyError) return;
      throw error;
    }
    // Drains a matched message still being committed.
    await record.transaction(async () => {});
  },
  async reset() {
    await coachService.shutDown();
    useLastCoachingContext.getState().clear();
  },
  async isClear() { return coachService.isIdle() && useLastCoachingContext.getState().sent === null; },
};
