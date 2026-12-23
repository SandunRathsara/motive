import { logEvent } from '@/lib/logger';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { openReviews } from '../reviews.registry';
import type { OpenReview } from '../reviews.types';

/** Runs each review in order. One that fails is logged and tried again at the next open; it never stops the others. */
export async function runOpenReviews(now: number = Date.now(), reviews: readonly OpenReview[] = openReviews): Promise<void> {
  for (const review of reviews) {
    if (!recordWritesAllowed()) return;
    try { await review.runIfDue(now); } catch { logEvent('review_failed', { errorCode: 'reviewFailed' }); }
  }
}
