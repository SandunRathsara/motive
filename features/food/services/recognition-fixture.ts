import {
  nutrientsForGrams, ProxyError, recipeNutrients, unknownNutrients,
  type FdcSnapshot, type ItemGrounding, type Nutrients, type RecognitionRequest, type RecognitionResponse, type RecognitionService, type RecognizedItem,
} from '@/lib/contracts/ai-proxy';

/**
 * The verification variant's stand-in for the Worker: the same words always give the same answer. Values are
 * synthetic (`publicationVersion: 'fixture'`), so they can never pass for a real FoodData Central match.
 */
const snapshot = (fdcId: number, description: string, [kcal, proteinG, carbsG, fatG]: [number, number, number, number], gramsPerMl: number | null = null): FdcSnapshot =>
  ({ fdcId, description, dataType: 'Survey (FNDDS)', publicationVersion: 'fixture', per100g: { kcal, proteinG, carbsG, fatG }, gramsPerMl });
const whiteRice = snapshot(900001, 'Rice, white, cooked', [130, 2.7, 28, 0.3]);
const brownRice = snapshot(900002, 'Rice, brown, cooked', [123, 2.7, 26, 1]);
const friedRice = snapshot(900003, 'Rice, fried', [174, 4.1, 31, 3.7]);
const chicken = snapshot(900004, 'Chicken thigh, cooked', [209, 26, 0, 11]);
const coconutMilk = snapshot(900005, 'Coconut milk', [197, 2, 3, 21]);
const onion = snapshot(900006, 'Onion, cooked', [44, 1.4, 10, 0.2]);
const egg = snapshot(900007, 'Egg, whole, boiled', [155, 12.6, 1.1, 10.6]);
const milk = snapshot(900008, 'Milk, whole', [61, 3.2, 4.8, 3.3], 1.03);

function nutrientsOf(grounding: ItemGrounding, grams: number | null): Nutrients {
  if (grounding.kind === 'direct') return nutrientsForGrams(grounding.source.per100g, grams);
  if (grounding.kind === 'unmatched') return unknownNutrients;
  return recipeNutrients(grounding.ingredients.map(({ source, grams: weight }) => (source ? nutrientsForGrams(source.per100g, weight) : unknownNutrients)));
}
const item = (input: Omit<RecognizedItem, 'nutrients' | 'preparation' | 'assumptions' | 'checkReasons' | 'alternatives'> & Partial<RecognizedItem>): RecognizedItem => ({
  preparation: null, assumptions: [], checkReasons: [], alternatives: [], ...input, nutrients: nutrientsOf(input.grounding, input.portion.grams),
});

/** Longest names first, so "chicken curry" isn't also read as something shorter. */
export const fixtureFoods: readonly { word: string; item: RecognizedItem }[] = [
  { word: 'chicken curry', item: item({
    name: 'Chicken curry', portion: { text: '1 bowl', amount: 240, unit: 'g', grams: 240 }, checkReasons: ['recipeEstimate'],
    assumptions: ['Made with coconut milk'],
    grounding: { kind: 'recipe', ingredients: [
      { name: 'chicken', grams: 120, source: chicken }, { name: 'coconut milk', grams: 80, source: coconutMilk }, { name: 'onion', grams: 40, source: onion },
    ] },
  }) },
  { word: 'kola kanda', item: item({
    name: 'Kola kanda', portion: { text: '1 cup', amount: 200, unit: 'ml', grams: null }, checkReasons: ['matchUncertain', 'nutrientsUnknown'],
    grounding: { kind: 'unmatched' },
  }) },
  { word: 'rice', item: item({
    name: 'Rice', preparation: 'boiled', portion: { text: '1 bowl', amount: 350, unit: 'g', grams: 350 }, checkReasons: ['portionGuessed'],
    grounding: { kind: 'direct', source: whiteRice },
    alternatives: [{ name: 'Brown rice', source: brownRice }, { name: 'Fried rice', source: friedRice }],
  }) },
  { word: 'egg', item: item({ name: 'Egg', preparation: 'boiled', portion: { text: '1 egg', amount: 50, unit: 'g', grams: 50 }, grounding: { kind: 'direct', source: egg } }) },
  { word: 'milk', item: item({ name: 'Milk', portion: { text: '1 glass', amount: 200, unit: 'ml', grams: 206 }, grounding: { kind: 'direct', source: milk } }) },
];
const unresolvedPhrase = 'the usual';

const wordsOf = (request: RecognitionRequest): string => {
  switch (request.mode) {
    // A photo can't be read here, so one without a caption is always the same plate.
    case 'photo': return request.caption ?? 'rice and chicken curry';
    case 'describe': return request.original.type === 'sentence' ? `${request.original.text} ${request.text}` : request.text;
    case 'sentence': case 'addItem': case 'clarification': return request.text;
  }
};

export function fixtureResponse(request: RecognitionRequest): RecognitionResponse {
  const words = wordsOf(request).toLowerCase();
  const found = fixtureFoods.filter(({ word }) => words.includes(word)).map((food) => food.item);
  const items = request.mode === 'clarification' ? found.slice(0, 1) : found;
  return items.length
    ? { outcome: 'recognized', items, unresolvedFragments: words.includes(unresolvedPhrase) ? [unresolvedPhrase] : [] }
    : { outcome: 'nothingRecognized', items: [], unresolvedFragments: [] };
}

export const fixtureRecognition: RecognitionService = {
  recognize: (request, { signal } = {}) => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new ProxyError('cancelled')); return; }
    const onAbort = () => { clearTimeout(timer); reject(new ProxyError('cancelled')); };
    // Long enough to see "Recognizing your meal…", short enough for a Maestro flow.
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(fixtureResponse(request)); }, 600);
    signal?.addEventListener('abort', onAbort);
  }),
};
