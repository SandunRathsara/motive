/**
 * Public safety contract (SAFE-1…SAFE-8). Text checks run on the device, offline and without consent, before any
 * model or network call. The repository, rules and phrase lists stay private: escalation records never reach the
 * Coaching Context (scripts/architecture enforces it for features/coach).
 */
import { safetyService } from './services/safety-service';

export type {
  DataCardsViewModel, DataSignCondition, DataSignParameters, DialTarget, EscalationAction, EscalationCardViewModel, EscalationTier, OpenDataCard,
  SafetyFixtureReport, SafetyGalleryItem, TextCheckResult, TextCheckSource, WeightSeedViewModel,
} from './safety.types';
export { SafetyError } from './safety.errors';
export type { SafetyErrorCode } from './safety.errors';

/** Matches text and records the one shown Warning Sign. A failed record write never hides the card. */
export const checkText = safetyService.checkText;
/** Validates the model's id, records it with source `chatModel`, returns the fixed card. Throws `invalidSign`. */
export const recordModelEscalation = safetyService.recordModelEscalation;
export const markOverridden = safetyService.markOverridden;
/** Runs the SAFE-6 episode state machine in its own transaction: never call it from inside another one. */
export const evaluateDataSign = safetyService.evaluateDataSign;
/** Rebuilds a stored card, for a chat thread or draft reopened later. */
export const escalationCard = safetyService.escalationCard;
export { dial } from './services/dialer';
export { useEscalationCall } from './hooks/useEscalationCall';
export { useDataCards } from './hooks/useDataCards';
export { useWeightChangeWatch } from './hooks/useWeightChangeWatch';
export { useSafetyFixtureReport } from './hooks/useSafetyFixtureReport';
export { useSafetyGallery } from './hooks/useSafetyGallery';
export { useWeightSeed } from './hooks/useWeightSeed';
export { safetyExportSection } from './services/export-section';
export { safetyEraseParticipant } from './services/erase-participant';
