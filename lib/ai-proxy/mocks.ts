import {
  nutrientsForGrams, ProxyError, type CoachingResponse, type CoachingService, type FdcSnapshot,
  type RecognitionRequest, type RecognitionResponse, type RecognitionService,
} from '@/lib/contracts/ai-proxy';

/**
 * Synthetic adapters for tests and development. No build selects them on its own: an unconfigured build
 * fails with `notConfigured` rather than put invented food in a real record.
 */
const source: FdcSnapshot = {
  fdcId: 1, description: 'Synthetic rice, cooked', dataType: 'Survey (FNDDS)', publicationVersion: 'mock',
  per100g: { kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5 }, gramsPerMl: null,
};
export const mockRecognition: RecognitionResponse = {
  outcome: 'recognized', unresolvedFragments: [],
  items: [{
    name: 'Synthetic rice', preparation: 'cooked', portion: { text: '1 bowl', amount: 200, unit: 'g', grams: 200 },
    assumptions: ['Medium bowl'], checkReasons: ['portionGuessed'], grounding: { kind: 'direct', source },
    nutrients: nutrientsForGrams(source.per100g, 200), alternatives: [],
  }],
};
export const mockCoaching: CoachingResponse = { answer: 'Synthetic answer.', evidenceRefs: [], insufficientData: false, escalation: null };

const settle = async <T>(respond: () => T | Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (signal?.aborted) throw new ProxyError('cancelled');
  const value = await respond();
  if (signal?.aborted) throw new ProxyError('cancelled');
  return value;
};
/** Throw a `ProxyError` from `respond` to simulate a failure. */
export const createMockRecognitionService = (
  respond: (request: RecognitionRequest) => RecognitionResponse | Promise<RecognitionResponse> = () => mockRecognition,
): RecognitionService => ({ recognize: (request, options) => settle(() => respond(request), options?.signal) });
export const createMockCoachingService = (
  respond: (body: string) => CoachingResponse | Promise<CoachingResponse> = () => mockCoaching,
): CoachingService => ({ ask: (body, options) => settle(() => respond(body), options?.signal) });
