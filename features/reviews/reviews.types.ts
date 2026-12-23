/** A review that decides for itself whether it is due, runs at most once per period and never replays. */
export interface OpenReview {
  readonly key: 'nutrition' | 'training';
  /** Runs after the Health refresh attempt, offline included. Resolves when nothing is due. */
  runIfDue(now: number): Promise<void>;
}
