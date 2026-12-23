import { recognitionRequestSchema, recognitionResponseSchema, proxyLimits, type RecognitionRequest, type RecognitionResponse } from '../../../lib/contracts/ai-proxy';
import { WorkerError } from '../errors';
import type { ModelSession } from '../providers/structured-call';
import { assembleItem } from './assemble';
import { acceptExtraction, extractionRequest } from './extract';
import { createFoodSearch, type Candidate } from './fdc';
import { acceptMatches, matchRequest, noMatch, type MatchSlot } from './match';

const itemCandidates = 8;
const ingredientCandidates = 5;

/** The image of a request that isn't validated yet, so size limits apply before anything else reads it. */
function imageIn(json: unknown): string | null {
  const { imageBase64, original } = (json ?? {}) as { imageBase64?: unknown; original?: { imageBase64?: unknown } | null };
  const image = imageBase64 ?? original?.imageBase64;
  return typeof image === 'string' ? image : null;
}

export function parseRecognitionRequest(json: unknown, bodyBytes: number): RecognitionRequest {
  const image = imageIn(json);
  if (bodyBytes - (image?.length ?? 0) > proxyLimits.textBodyBytes) throw new WorkerError('payloadTooLarge');
  if (image !== null) {
    const padding = image.endsWith('==') ? 2 : image.endsWith('=') ? 1 : 0;
    if (image.length / 4 * 3 - padding > proxyLimits.imageBytes) throw new WorkerError('payloadTooLarge');
    // Every JPEG starts with FF D8 FF.
    if (!image.startsWith('/9j/')) throw new WorkerError('invalidRequest');
  }
  const parsed = recognitionRequestSchema.safeParse(json);
  if (!parsed.success) throw new WorkerError('invalidRequest');
  return parsed.data;
}

const samplePhoto = { imageBase64: '', caption: 'c' };
const sampleRequests: RecognitionRequest[] = [
  { mode: 'photo', ...samplePhoto },
  { mode: 'sentence', text: 't' },
  { mode: 'addItem', text: 't' },
  { mode: 'clarification', text: 't', item: { name: 'n', preparation: null, portion: { text: 'p', amount: null, unit: 'g', grams: null } } },
  { mode: 'describe', text: 't', original: { type: 'photo', ...samplePhoto } },
  { mode: 'describe', text: 't', original: { type: 'sentence', text: 'o' } },
];
const sampleCandidate: Candidate = {
  brand: 'b',
  source: { fdcId: 1, description: 'd', dataType: 'Branded', publicationVersion: 'v', per100g: { kcal: null, proteinG: null, carbsG: null, fatG: null }, gramsPerMl: null },
};
/** Every prompt and schema of this route, filled with fixed samples, for the dev-only prompt hash. */
export const recognitionPrompts: readonly object[] = [
  ...sampleRequests.map(extractionRequest),
  { match: matchRequest((['item', 'ingredient'] as const).map((kind) => ({ kind, label: 'l', candidates: [sampleCandidate] }))) },
];

/** The FR-1 pipeline, shared by all five modes: extract, search FDC, constrained match, deterministic nutrients. */
export async function recognize(request: RecognitionRequest, model: ModelSession, fdcApiKey: string): Promise<RecognitionResponse> {
  const { items, unresolved } = await model.call(extractionRequest(request), acceptExtraction(request.mode));

  // Items search first, so a long recipe can't use up the searches they need.
  const search = createFoodSearch(fdcApiKey);
  const itemSearches = items.map((item) => search(item.search, { brand: item.brand, limit: itemCandidates }));
  const ingredientSearches = items.map((item) => item.recipe.map(({ name }) => search(name, { brand: null, limit: ingredientCandidates })));
  const [itemFoods, ingredientFoods] = await Promise.all([Promise.all(itemSearches), Promise.all(ingredientSearches.map((searches) => Promise.all(searches)))]);

  const itemSlots = items.map((item, index): MatchSlot => ({
    kind: 'item', label: [item.brand, item.name, item.preparation].filter(Boolean).join(', '), candidates: itemFoods[index],
  }));
  const ingredientSlots = items.map((item, index) => item.recipe.map((part, position): MatchSlot => ({
    kind: 'ingredient', label: part.name, candidates: ingredientFoods[index][position],
  })));
  const slots = [...itemSlots, ...ingredientSlots.flat()];
  const matching = matchRequest(slots);
  const matches = matching ? await model.call(matching, acceptMatches(slots)) : slots.map(() => noMatch);

  let next = items.length;
  const recognized = items.map((item, index) => assembleItem(item, matches[index], item.recipe.map((part) => ({
    name: part.name, grams: part.grams, source: matches[next++].ranked[0] ?? null,
  }))));

  const response = recognitionResponseSchema.safeParse({
    outcome: recognized.length ? 'recognized' : 'nothingRecognized', items: recognized, unresolvedFragments: unresolved,
  });
  if (!response.success) throw new WorkerError('invalidOutput');
  return response.data;
}
