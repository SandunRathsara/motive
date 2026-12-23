import type { ProxyErrorCode } from '@/lib/contracts/ai-proxy';
import type { FallbackReason } from './coach.schemas';

export type CoachErrorCode = 'readFailed' | 'writeFailed' | 'recordWritesBlocked' | 'invalidState' | 'notFound';
/** Carries a code only: never chat text, SQL or a provider message (DATA-7). */
export class CoachError extends Error {
  constructor(readonly code: CoachErrorCode) { super(code); this.name = 'CoachError'; }
}

export const fallbackReasonByProxyCode: Record<ProxyErrorCode, FallbackReason> = {
  unauthorized: 'notEnrolled', clockSkew: 'clockSkew', capReached: 'capReached', disabled: 'disabled', payloadTooLarge: 'tooLarge',
  invalidRequest: 'unavailable', timeout: 'timeout', upstream: 'unavailable', refusal: 'refusal', invalidOutput: 'invalidAnswer',
  fdcUnavailable: 'unavailable', offline: 'offline', consentRequired: 'consentRequired', notConfigured: 'notConfigured', cancelled: 'interrupted',
};

/**
 * Refused before the model saw anything: the question is truthfully "not sent". `offline` isn't here, because the
 * connection may have dropped after the question left.
 */
export const neverReachedModel: ReadonlySet<ProxyErrorCode> = new Set<ProxyErrorCode>([
  'unauthorized', 'clockSkew', 'capReached', 'disabled', 'payloadTooLarge', 'invalidRequest', 'consentRequired', 'notConfigured',
]);
/** Refused on the device: nothing left it, so What the coach can see keeps the previous request. */
export const neverLeftDevice: ReadonlySet<ProxyErrorCode> = new Set<ProxyErrorCode>(['consentRequired', 'notConfigured']);
