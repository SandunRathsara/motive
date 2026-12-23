import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { RecordNotReadyError, requireRecord } from '@/lib/persistence';
import { foodUndo } from '../food.undo';
import { foodQueue, foodService, itemRuns } from './food';
import { temporaryPhotoRoots } from './photos';

/**
 * Drafts, entries and stored photos live in the record tree, which the eraser removes as a whole. This
 * participant stops every send first, and hands over the image libraries' cache folders, whose files still
 * carry EXIF if a capture was interrupted.
 */
export const foodEraseParticipant: EraseParticipant = {
  key: 'food', owner: 'food',
  async quiesce() {
    await Promise.all([foodQueue.stop(), itemRuns.abortAll(), foodUndo.clear()]);
    await foodService.reset();
    let record;
    try { record = requireRecord(); }
    catch (error) {
      // Recovery and interrupted-erase retries may have no open record to drain.
      if (error instanceof RecordNotReadyError) return;
      throw error;
    }
    await record.transaction(async () => {});
  },
  async roots() { return temporaryPhotoRoots(); },
  async reset() { await Promise.all([foodQueue.stop(), itemRuns.abortAll(), foodUndo.clear()]); await foodService.reset(); },
  async isClear() { return foodUndo.isClear() && foodService.isClear() && itemRuns.snapshot().size === 0; },
};
