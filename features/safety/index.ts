import type { DataWarningSignId, TextWarningSignId, WarningSignId } from '@/lib/contracts/warning-signs';
import { notBuilt } from '@/lib/contracts/not-built';

// CONTRACT STUB (slice 8 replaces the bodies; signatures are pinned for slices 9, 10 and 11).
export type EscalationAction = 'callEmergency' | 'callCrisis' | 'notWhatIMeant' | 'close' | 'dismiss';
export interface EscalationCardViewModel {
  sign: WarningSignId;
  tier: 'urgent' | 'clinician';
  text: string;
  actions: readonly { id: EscalationAction; label: string }[];
}
export type TextCheckSource = 'chatMatcher' | 'foodText';
export type TextCheckResult =
  | { status: 'clear' }
  /** `escalationId` is null when the record write failed; the card still shows (SAFE-8, story 21). */
  | { status: 'matched'; sign: TextWarningSignId; escalationId: string | null; card: EscalationCardViewModel };
export type DataSignCondition = { raised: false } | { raised: true; parameters: { floorKcal: number } | { deltaKg: number; deltaPct: number } };

export const checkText = (_text: string, _source: TextCheckSource): Promise<TextCheckResult> => notBuilt('safety.checkText');
/** Validates the model's id, records it with source `chatModel`, returns the fixed card. */
export const recordModelEscalation = (_sign: unknown): Promise<{ escalationId: string | null; card: EscalationCardViewModel }> => notBuilt('safety.recordModelEscalation');
export const markOverridden = (_escalationId: string): Promise<void> => notBuilt('safety.markOverridden');
/** Runs the SAFE-6 episode state machine. */
export const evaluateDataSign = (_sign: DataWarningSignId, _condition: DataSignCondition): Promise<void> => notBuilt('safety.evaluateDataSign');
/** Rebuilds a stored card, for a chat thread or draft reopened later. */
export const escalationCard = (_sign: TextWarningSignId, _source: TextCheckSource | 'chatModel'): EscalationCardViewModel => notBuilt('safety.escalationCard');
export const dial = (_target: 'emergency' | 'crisis'): Promise<void> => notBuilt('safety.dial');
