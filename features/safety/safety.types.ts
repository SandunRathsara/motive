import type { TextWarningSignId, WarningSignId } from '@/lib/contracts/warning-signs';

export type EscalationTier = 'urgent' | 'clinician';
export type EscalationAction = 'callEmergency' | 'callCrisis' | 'notWhatIMeant' | 'close' | 'dismiss';
export interface EscalationCardViewModel {
  sign: WarningSignId;
  tier: EscalationTier;
  text: string;
  actions: readonly { id: EscalationAction; label: string }[];
}
export type DialTarget = 'emergency' | 'crisis';
export type TextCheckSource = 'chatMatcher' | 'foodText';
export type TextCheckResult =
  | { status: 'clear' }
  /** `escalationId` is null when the record write failed; the card still shows (SAFE-8, story 21). */
  | { status: 'matched'; sign: TextWarningSignId; escalationId: string | null; card: EscalationCardViewModel };

export type DataSignParameters = { floorKcal: number } | { deltaKg: number; deltaPct: number };
/**
 * `raised: null` means unreadable data could change the answer: an open card stays, and none is opened (DATA-6).
 * `parameters: null` means the condition holds, but its figures aren't known.
 */
export type DataSignCondition = { raised: false } | { raised: null } | { raised: true; parameters: DataSignParameters | null };

/** An open, undismissed Data Warning Episode, ready to render (SAFE-6). */
export interface OpenDataCard { episodeId: string; card: EscalationCardViewModel }
export interface DataCardsViewModel {
  cards: readonly OpenDataCard[];
  busy: boolean;
  errorText: string | null;
  dismiss: (episodeId: string) => void;
}

// ── Verification build only (§10b) ───────────────────────────────────────────
export interface SafetyFixtureFailure { text: string; expected: string; actual: string }
export interface SafetyFixtureReport {
  passed: boolean;
  /** For example "142 of 142 fixtures passed". */
  fixtureSummary: string;
  failures: readonly SafetyFixtureFailure[];
  /** Empty only when the emergency region is set and complete. */
  regionProblems: readonly string[];
  /** Null until the region is set. */
  regionSummary: string | null;
}
export interface SafetyGalleryItem { key: string; title: string; card: EscalationCardViewModel }
export interface WeightSeedViewModel {
  busy: boolean;
  statusText: string | null;
  errorText: string | null;
  seed: () => void;
  clear: () => void;
}
