export type SafetyErrorCode =
  | 'recordWritesBlocked' | 'writeFailed' | 'readFailed' | 'escalationNotFound'
  | 'invalidSign' | 'invalidCondition' | 'regionNotSet' | 'dialFailed';

/** Carries a stable code only: never message text, a phrase or a Warning Sign id (DATA-7). */
export class SafetyError extends Error {
  constructor(readonly code: SafetyErrorCode) { super(code); this.name = 'SafetyError'; }
}
