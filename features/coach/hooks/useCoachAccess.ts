import { useConsent, type ConsentStatus } from '@/features/consent';
import { isVerification, workerUrl } from '@/lib/build';
import { useOnline } from '@/lib/native/connectivity';
import { fallbackReasonText } from '../coach.fallback';
import type { AskCoachViewModel, CoachAccess } from '../coach.types';

/** `configured`: this build has a provider and a Worker address, or answers from the scripted adapter (D5). */
export function coachAccess({ configured, status, online }: { configured: boolean; status: ConsentStatus | 'loading'; online: boolean }): CoachAccess {
  if (!configured) return { state: 'notConfigured', reasonText: fallbackReasonText.notConfigured };
  if (status === 'loading') return { state: 'loading', reasonText: null };
  if (!online) return { state: 'offline', reasonText: 'You’re offline. Questions can’t be sent, and nothing is queued.' };
  if (status === 'termsChanged') return { state: 'consentNeeded', reasonText: 'The AI Coach terms changed. Review them to keep asking questions.' };
  if (status !== 'granted') return { state: 'consentNeeded', reasonText: 'AI Coach is off. Turn it on to ask questions.' };
  return { state: 'ready', reasonText: null };
}

export function useCoachAccess(): CoachAccess {
  const { status, terms } = useConsent('aiCoach');
  const online = useOnline();
  return coachAccess({ status, online, configured: isVerification || (terms.provider !== null && workerUrl !== undefined) });
}

/** "Ask the coach" on a Plan Change's explanation (PLAN-4): with consent it asks, without it the consent sheet opens first. */
export function askCoach(access: CoachAccess, planChangeNumber: number | null): AskCoachViewModel {
  if (planChangeNumber === null) return { status: 'disabled', reasonText: null };
  switch (access.state) {
    case 'ready': return { status: 'ask', reasonText: null };
    case 'consentNeeded': return { status: 'consent', reasonText: access.reasonText };
    case 'loading': case 'offline': case 'notConfigured': return { status: 'disabled', reasonText: access.reasonText };
  }
}
export const useAskCoach = (planChangeNumber: number | null): AskCoachViewModel => askCoach(useCoachAccess(), planChangeNumber);
