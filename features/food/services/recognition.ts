import { createRecognitionService } from '@/features/ai-proxy';
import { workerUrl } from '@/lib/build';
import type { RecognitionService } from '@/lib/contracts/ai-proxy';

/**
 * Only a verification build may hold the fixture adapter. The variable is tested here, spelled out, so the
 * bundler folds the comparison and drops the `require` from owner builds (BUILD-1).
 */
const fixtures = process.env.EXPO_PUBLIC_APP_VARIANT === 'verification'
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would always be bundled
  ? (require('./recognition-fixture') as typeof import('./recognition-fixture'))
  : null;

/**
 * The one place the food feature gets its recognition adapter. A verification build without a dev Worker URL
 * answers from fixtures, so the Maestro flows are repeatable; an owner build without one fails with
 * `notConfigured`, and its drafts stay pending.
 */
export const recognition: RecognitionService = fixtures && !workerUrl ? fixtures.fixtureRecognition : createRecognitionService();
