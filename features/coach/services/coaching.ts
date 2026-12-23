import { ProxyError, type CoachingService } from '@/lib/contracts/ai-proxy';

/** Fails closed until the AI-1 provider amendment is recorded: nothing leaves the device (COACH-8). */
const notConfigured: CoachingService = { ask: () => Promise.reject(new ProxyError('notConfigured')) };

function compose(): CoachingService {
  // D5: `process.env` is inlined at build time, so owner bundles drop this branch and never include the module.
  if (process.env.EXPO_PUBLIC_APP_VARIANT === 'verification') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would ship the scripted adapter to owners.
    const scripted = require('./scripted-coaching') as typeof import('./scripted-coaching');
    return scripted.scriptedCoaching;
  }
  return notConfigured;
}

/** The only place the app's CoachingService is chosen. */
export const coachingService: CoachingService = compose();
