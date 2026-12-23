import { notBuilt } from '@/lib/contracts/not-built';

// CONTRACT STUB (slice 7 replaces the bodies; signatures are pinned for slices 9 and 11).
export type ConsentKind = 'foodRecognition' | 'aiCoach';
export type ConsentStatus = 'granted' | 'notAsked' | 'revoked' | 'termsChanged';
/** Copy and identity of the current AI-1 provider terms. `provider` is null until the AI-1 amendment is recorded. */
export interface ConsentTerms { provider: string | null; termsVersion: string; dataSent: string; retention: string; withoutIt: string }
export interface ConsentViewModel {
  kind: ConsentKind; status: ConsentStatus | 'loading'; terms: ConsentTerms; busy: boolean; errorText: string | null;
  grant: () => Promise<boolean>; revoke: () => Promise<boolean>;
}
export const consentTerms = (_kind: ConsentKind): ConsentTerms => notBuilt('consent.terms');
export const consentStatus = (_kind: ConsentKind): Promise<ConsentStatus> => notBuilt('consent.status');
export const grantConsent = (_kind: ConsentKind): Promise<void> => notBuilt('consent.grant');
export const revokeConsent = (_kind: ConsentKind): Promise<void> => notBuilt('consent.revoke');
/** Fires after a committed grant or revoke, so queues and in-flight sends can stop. Returns unsubscribe. */
export const onConsentChanged = (_listener: (kind: ConsentKind, status: ConsentStatus) => void): (() => void) => notBuilt('consent.onChanged');
export const useConsent = (_kind: ConsentKind): ConsentViewModel => notBuilt('consent.useConsent');
