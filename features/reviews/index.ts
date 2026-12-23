// CONTRACT STUB (slice 6 owns this feature). It composes what `plan` may not import: it registers the kinds
// exported by `workouts` and `nutrition`, and runs each `OpenReview` once the open-time Health refresh settles.
export type { OpenReview } from './reviews.types';
/** Mounted once by the root layout, after `useHealthSyncOnOpen`. */
export function useReviewsOnOpen(_enabled: boolean): void {}
