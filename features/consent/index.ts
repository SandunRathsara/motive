import type { ConsentKind, ConsentStatus } from './consent.schemas';
import { consentService, type ConsentListener } from './services/consent-service';

export type { ConsentKind, ConsentStatus } from './consent.schemas';
export { aiRetentionNotice, consentTerms } from './consent.terms';
export type { ConsentTerms } from './consent.terms';
/** Rejects with `ConsentError` when the record can't be read; treat that as not granted. */
export const consentStatus = (kind: ConsentKind): Promise<ConsentStatus> => consentService.status(kind);
export const grantConsent = (kind: ConsentKind): Promise<void> => consentService.grant(kind);
export const revokeConsent = (kind: ConsentKind): Promise<void> => consentService.revoke(kind);
/** Fires after a committed grant or revoke, so queues and in-flight sends can stop. Returns unsubscribe. */
export const onConsentChanged = (listener: ConsentListener): (() => void) => consentService.onChanged(listener);
export { ConsentError } from './services/consent-service';
export type { ConsentErrorCode } from './services/consent-service';
export { useConsent } from './hooks/useConsent';
export type { ConsentViewModel } from './hooks/useConsent';
export { consentKeys } from './hooks/query-keys';
export { consentExportSection } from './services/export-section';
export { consentEraseParticipant } from './services/erase-participant';
