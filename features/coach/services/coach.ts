import { AppState } from 'react-native';
import { consentStatus, onConsentChanged } from '@/features/consent';
import { checkText, escalationCard, markOverridden, recordModelEscalation } from '@/features/safety';
import { isOnline } from '@/lib/native/connectivity';
import { queryClient } from '@/lib/query/client';
import { useLastCoachingContext } from '@/store/last-coaching-context';
import { coachKeys } from '../hooks/query-keys';
import { createCoachId, createCoachRepository, inCoachTransaction } from './coach-repository';
import { createCoachService } from './coach-service';
import { readCoachSnapshot } from './coach-snapshot';
import { coachingService } from './coaching';

export const coachRepository = createCoachRepository();

/** The app-wide coach. One instance, so one request runs at a time whichever screen started it. */
export const coachService = createCoachService({
  repository: coachRepository, transaction: (work) => inCoachTransaction(work), coaching: coachingService,
  checkText: (text) => checkText(text, 'chatMatcher'), recordModelEscalation, markOverridden,
  escalationCard: (sign) => escalationCard(sign, 'chatModel'),
  consentStatus: () => consentStatus('aiCoach'), isOnline, readSnapshot: readCoachSnapshot,
  lastContext: {
    get: () => useLastCoachingContext.getState().sent,
    hold: (sent) => useLastCoachingContext.getState().hold(sent),
    clear: () => useLastCoachingContext.getState().clear(),
  },
  watchInterruptions: (notify) => {
    const app = AppState.addEventListener('change', (state) => { if (state === 'background') notify('background'); });
    const stopConsent = onConsentChanged((kind, status) => { if (kind === 'aiCoach' && status !== 'granted') notify('revoked'); });
    return () => { app.remove(); stopConsent(); };
  },
  onChanged: () => { void queryClient.invalidateQueries({ queryKey: coachKeys.all }); },
  now: Date.now, newId: createCoachId,
});
