import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { nutritionReview } from './nutrition-review';

/** Marks, reviews and the estimate live in the record database; the only in-memory state is a running review. */
export const nutritionEraseParticipant: EraseParticipant = {
  key: 'nutrition', owner: 'nutrition',
  quiesce: () => nutritionReview.settled(),
  reset: () => nutritionReview.settled(),
  async isClear() { return nutritionReview.isIdle(); },
};
