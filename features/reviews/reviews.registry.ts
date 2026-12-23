import { registerPlanChangeKinds } from '@/features/plan';
import { nutritionOpenReview, nutritionPlanChangeKinds } from '@/features/nutrition';
import { trainingOpenReview, trainingPlanChangeKinds } from '@/features/workouts';
import type { OpenReview } from './reviews.types';

/**
 * The only place that knows every rule. A slice adds its kinds to the first list and its review to the second.
 * Registration happens when the root layout loads this module, before any screen reads a Plan Change.
 */
registerPlanChangeKinds([
  ...trainingPlanChangeKinds,
  ...nutritionPlanChangeKinds,
]);

/** In run order: the nutrition review comes before the training review (PLAN-5). */
export const openReviews: readonly OpenReview[] = [
  nutritionOpenReview,
  trainingOpenReview,
];
