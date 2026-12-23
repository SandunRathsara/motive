export class NutritionReviewError extends Error {
  constructor(readonly code: 'invalidRecord' | 'invalidInput' | 'recordWritesBlocked' | 'readFailed' | 'writeFailed' | 'engineMismatch', readonly skippedCount = 0) {
    super(code); this.name = 'NutritionReviewError';
  }
}
