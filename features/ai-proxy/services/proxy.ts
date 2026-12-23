import { workerUrl } from '@/lib/build';
import type { CoachingService, RecognitionService } from '@/lib/contracts/ai-proxy';
import { createProxyCoachingService } from '@/lib/ai-proxy/coaching';
import { aiProvider } from '@/lib/ai-proxy/provider';
import { createProxyRecognitionService } from '@/lib/ai-proxy/recognition';
import { createProxyTransport } from '@/lib/ai-proxy/transport';
import { isOnline } from '@/lib/native/connectivity';
import { createNativeProxyKey } from '@/lib/native/proxy-key';
import { consentStatus, onConsentChanged } from '@/features/consent';
import { recordWritesAllowed } from '@/store/record-lifecycle';

export const proxyKey = createNativeProxyKey();

/** The one transport: every send in the app passes its provider, consent, size and signing checks. */
export const proxyTransport = createProxyTransport({
  origin: workerUrl, provider: aiProvider, key: proxyKey,
  consentGranted: async (use) => await consentStatus(use) === 'granted',
  sendsAllowed: () => recordWritesAllowed(),
  isOnline, fetch: (url, init) => fetch(url, init), now: () => Date.now(),
});

// Consent is checked before each send; this ends what already left when it is withdrawn.
onConsentChanged((kind, status) => { if (status !== 'granted') proxyTransport.cancelUse(kind); });

/** Fail with `notConfigured` while the build has no Worker address (or no provider is set). */
export const createRecognitionService = (): RecognitionService => createProxyRecognitionService(proxyTransport);
export const createCoachingService = (): CoachingService => createProxyCoachingService(proxyTransport);
