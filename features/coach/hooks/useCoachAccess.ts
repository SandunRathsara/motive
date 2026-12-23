import { useConsent, type ConsentStatus, type ConsentViewModel } from '@/features/consent';
import { isVerification } from '@/lib/build';
import { useOnline } from '@/lib/native/connectivity';
import { fallbackReasonText } from '../coach.fallback';
import type { AskCoachViewModel, CoachAccess } from '../coach.types';

/** `scripted`: the verification variant answers from its scripted adapter whether or not a provider is recorded (D5). */
export function coachAccess(input: { provider: string | null; status: ConsentStatus | 'loading'; online: boolean; scripted?: boolean }): CoachAccess {
  if (input.provider === null && !input.scripted) return { state: 'notConfigured', reasonText: fallbackReasonText.notConfigured };
  if (input.status === 'loading') return { state: 'loading', reasonText: null };
  if (!input.online) return { state: 'offline', reasonText: 'You’re offline. Questions can’t be sent, and nothing is queued.' };
  if (input.status === 'termsChanged') return { state: 'consentNeeded', reasonText: 'The AI Coach terms changed. Review them to keep asking questions.' };
  if (input.status !== 'granted') return { state: 'consentNeeded', reasonText: 'AI Coach is off. Turn it on to ask questions.' };
  return { state: 'ready', reasonText: null };
}

export function useCoachAccess(): CoachAccess {
  const { status, terms } = useConsent('aiCoach');
  return coachAccess({ status, provider: terms.provider, online: useOnline(), scripted: isVerification });
}

/** COACH-3. On a revocation the coach service itself stops a request on its way and empties What the coach can see. */
export function useAiCoachConsent(): ConsentViewModel & { configured: boolean } {
  const consent = useConsent('aiCoach');
  return { ...consent, configured: consent.terms.provider !== null || isVerification };
}

const consentText: Record<ConsentStatus | 'loading', string> = {
  loading: 'Loading…', granted: 'On', notAsked: 'Off', revoked: 'Off', termsChanged: 'Off · terms changed',
};
/** Settings rows (DATA-9). */
export function useAiCoachSettings() {
  const { status, configured } = useAiCoachConsent();
  return { statusText: configured ? consentText[status] : 'Not set up yet' };
}

/** "Ask the coach" on a Plan Change's explanation (PLAN-4): online with consent it asks, without consent it opens the consent screen. */
export function useAskCoach(planChangeNumber: number | null): AskCoachViewModel {
  const access = useCoachAccess();
  if (planChangeNumber === null || access.state === 'loading') return { status: 'disabled', reasonText: access.reasonText };
  if (access.state === 'ready') return { status: 'ask', reasonText: null };
  if (access.state === 'consentNeeded') return { status: 'consent', reasonText: access.reasonText };
  return { status: 'disabled', reasonText: access.reasonText };
}
