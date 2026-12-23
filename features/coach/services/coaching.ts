import { createCoachingService } from '@/features/ai-proxy';
import type { CoachingService } from '@/lib/contracts/ai-proxy';

/**
 * The only place the app's CoachingService is chosen: slice 7's signing client, or the scripted adapter in the
 * verification variant (D5). The variable is spelled out so the bundler folds the comparison and drops the `require`
 * from owner bundles; the architecture check keeps every other file away from the scripted module.
 */
export const coachingService: CoachingService = process.env.EXPO_PUBLIC_APP_VARIANT === 'verification'
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would ship the scripted adapter to owners.
  ? (require('./scripted-coaching') as typeof import('./scripted-coaching')).scriptedCoaching
  : createCoachingService();
