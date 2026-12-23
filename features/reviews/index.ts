// Composes what `plan` may not import: registers each feature's Plan Change kinds and runs its review on open.
export type { OpenReview } from './reviews.types';
export { useReviewsOnOpen } from './hooks/useReviewsOnOpen';
export { runOpenReviews } from './services/run-open-reviews';
