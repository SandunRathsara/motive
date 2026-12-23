export type FoodErrorCode =
  | 'notFound' | 'invalidState' | 'invalidRows' | 'recordWritesBlocked' | 'readFailed' | 'writeFailed'
  | 'noItems' | 'lastItem' | 'invalidTime' | 'cameraDenied' | 'cameraUnavailable' | 'photoFailed';

/** Never carries food text, a file path or a provider message (DATA-7). */
export class FoodError extends Error {
  constructor(readonly code: FoodErrorCode, readonly skippedCount = 0) { super(code); this.name = 'FoodError'; }
}
