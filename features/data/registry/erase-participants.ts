import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { metricsEraseParticipant } from '@/features/metrics';
import { healthEraseParticipant } from '@/features/health';
import { planEraseParticipant } from '@/features/plan';
import { nutritionEraseParticipant } from '@/features/nutrition';
import { workoutsEraseParticipant } from '@/features/workouts';
import { consentEraseParticipant } from '@/features/consent';
import { foodEraseParticipant } from '@/features/food';
import { aiProxyEraseParticipant } from '@/features/ai-proxy';
import { safetyEraseParticipant } from '@/features/safety';
import { coachEraseParticipant } from '@/features/coach';

/** The record tree and Query caches are built in to the eraser. */
export const eraseParticipants: readonly EraseParticipant[] = [
  metricsEraseParticipant,
  healthEraseParticipant,
  planEraseParticipant,
  workoutsEraseParticipant,
  consentEraseParticipant,
  foodEraseParticipant,
  aiProxyEraseParticipant,
  nutritionEraseParticipant,
  safetyEraseParticipant,
  coachEraseParticipant,
];
