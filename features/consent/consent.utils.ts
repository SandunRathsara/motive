import type { ConsentRecord, ConsentStatus } from './consent.schemas';
import type { ConsentTerms } from './consent.terms';

/** Granted only while the latest row is unrevoked and matches the current provider and terms (DATA-5). */
export function consentStatusFor(
  latest: Pick<ConsentRecord, 'provider' | 'termsVersion' | 'revokedAt'> | null,
  current: Pick<ConsentTerms, 'provider' | 'termsVersion'>,
): ConsentStatus {
  if (!latest) return 'notAsked';
  if (latest.revokedAt !== null) return 'revoked';
  return latest.provider === current.provider && latest.termsVersion === current.termsVersion ? 'granted' : 'termsChanged';
}
