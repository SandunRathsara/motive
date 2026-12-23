import { reset } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxyLimits, proxyPaths, recognitionResponseSchema, unknownNutrients, type RecognitionRequest } from '../../../lib/contracts/ai-proxy';
import { anthropicReply, call, food, stubUpstreams, type FoodQuery } from '../../test/support';
import { maxSearches, normalizeFoodName, toSnapshot } from './fdc';

afterEach(async () => { vi.unstubAllGlobals(); await reset(); });

const jpeg = '/9j/AAAA';
const item = (overrides: object = {}) => ({
  name: 'White rice', preparation: 'boiled', brand: null, search: 'rice white cooked', portion: '1 bowl', amount: 200, unit: 'g', grams: 200,
  assumptions: [], recipe: [], portionGuessed: true, identityUncertain: false, ...overrides,
});
const extracted = (items: object[], unresolved: string[] = []) => () => anthropicReply({ items, unresolved });
const matched = (matches: object) => () => anthropicReply(matches);
const rice = food(101, 'Rice, white, cooked');
const good = (...ids: number[]) => ({ fit: 'good', ids });

async function run(model: (() => Response)[], fdc?: (query: FoodQuery) => object[] | Response, body: RecognitionRequest = { mode: 'sentence', text: 'a bowl of rice' }) {
  const calls = stubUpstreams({ model, fdc });
  const reply = await call(proxyPaths.recognition, { body });
  return { reply, calls, queries: calls.fdc.map((made) => JSON.parse(made.body) as FoodQuery) };
}
async function recognized(...args: Parameters<typeof run>) {
  const { reply, ...rest } = await run(...args);
  expect(reply.status).toBe(200);
  return { ...recognitionResponseSchema.parse(reply.json), ...rest };
}

describe('every mode uses one pipeline', () => {
  const modes: { body: RecognitionRequest; image: boolean; told: string[] }[] = [
    { body: { mode: 'photo', imageBase64: jpeg, caption: 'my lunch' }, image: true, told: ['my lunch'] },
    { body: { mode: 'sentence', text: 'a bowl of rice' }, image: false, told: ['a bowl of rice'] },
    { body: { mode: 'addItem', text: 'and some rice' }, image: false, told: ['and some rice', 'exactly that one item'] },
    { body: { mode: 'clarification', text: 'it was brown', item: { name: 'White rice', preparation: null, portion: { text: '1 bowl', amount: 200, unit: 'g', grams: 200 } } }, image: false, told: ['it was brown', '1 bowl'] },
    { body: { mode: 'describe', text: 'it is kiribath', original: { type: 'photo', imageBase64: jpeg, caption: 'breakfast' } }, image: true, told: ['it is kiribath', 'breakfast'] },
    { body: { mode: 'describe', text: 'with curry', original: { type: 'sentence', text: 'rice' } }, image: false, told: ['with curry', 'rice'] },
  ];

  it.each(modes)('$body.mode (image: $image)', async ({ body, image, told }) => {
    const { items, calls } = await recognized([extracted([item()]), matched({ item1: good(101) })], () => [rice], body);
    expect(items).toMatchObject([{ name: 'White rice', grounding: { kind: 'direct', source: { fdcId: 101 } } }]);
    const [extraction, matching] = calls.model.map((made) => made.body);
    for (const text of told) expect(extraction).toContain(text);
    expect(extraction.includes(jpeg)).toBe(image);
    expect(matching.includes(jpeg)).toBe(false);
  });

  it.each(['addItem', 'clarification'] as const)('allows one item only for %s', async (mode) => {
    const body = modes.find((entry) => entry.body.mode === mode)?.body;
    const two = extracted([item(), item({ name: 'Tea' })]);
    expect((await run([two, two], undefined, body)).reply.json).toEqual({ error: 'invalidOutput' });
    // No item is an answer to "add rice", but never to a clarification of an item that exists.
    const none = await run([extracted([]), extracted([])], undefined, body);
    expect(none.reply.json).toMatchObject(mode === 'addItem' ? { outcome: 'nothingRecognized' } : { error: 'invalidOutput' });
  });
});

describe('grounding', () => {
  it('computes nutrients from the matched record and keeps three alternatives', async () => {
    const candidates = [101, 102, 103, 104, 105].map((id) => food(id, `Rice ${id}`));
    const { items: [result], outcome, queries, calls } = await recognized([extracted([item()], ['a thing']), matched({ item1: good(102, 101, 103, 104, 105) })], () => candidates);
    expect(outcome).toBe('recognized');
    expect(result.nutrients).toEqual({ kcal: 260, proteinG: 5.4, carbsG: 56, fatG: 0.6 });
    expect(result.grounding).toMatchObject({ kind: 'direct', source: { fdcId: 102, dataType: 'Survey (FNDDS)', publicationVersion: '2024-10-31', per100g: { kcal: 130 } } });
    expect(result.alternatives.map(({ source }) => source.fdcId)).toEqual([101, 103, 104]);
    expect(result.checkReasons).toEqual(['portionGuessed']);
    expect(queries).toEqual([{ query: 'rice white cooked', dataType: ['Survey (FNDDS)', 'Foundation', 'SR Legacy'], pageSize: 8 }]);
    expect(calls.fdc[0].headers.get('x-api-key')).toBe('synthetic-fdc-key');
    expect(calls.fdc[0].url).not.toContain('synthetic');
    // The match enum holds the returned IDs and nothing about the meal.
    expect(JSON.parse(calls.model[1].body)).toMatchObject({ output_config: { format: { schema: { properties: { item1: { properties: { ids: { items: { enum: [101, 102, 103, 104, 105] } } } } } } } } });
  });

  it('searches branded foods only when a brand was named', async () => {
    const branded = food(401, 'RICE', { dataType: 'Branded', brandOwner: "Test's Best Foods" });
    const { items, queries, calls } = await recognized([extracted([item({ brand: "Test's Best" })]), matched({ item1: good(401) })], ({ dataType }) => dataType[0] === 'Branded' ? [branded] : [rice]);
    // The matcher sees the brand; the stored record stays FDC's own.
    expect(calls.model[1].body).toContain("401: RICE [Branded, brand: Test's Best Foods]");
    expect(items[0].grounding).toMatchObject({ kind: 'direct', source: { fdcId: 401, description: 'RICE' } });
    expect(queries.map(({ dataType }) => dataType)).toContainEqual(['Branded']);
    expect(queries.find(({ dataType }) => dataType[0] === 'Branded')?.query).toBe('test s best rice white cooked');
  });

  it('builds a Recipe Estimate when nothing matches the dish, and leaves an ungrounded part unknown', async () => {
    const dish = item({ name: 'Kottu', search: 'kottu', amount: 300, grams: 300, recipe: [{ name: 'Rice', grams: 200 }, { name: 'Mystery sauce', grams: 100 }] });
    const search = ({ query }: FoodQuery) => query === 'mystery sauce' ? [] : [rice];
    const partial = await recognized([extracted([dish]), matched({ item1: { fit: 'none', ids: [] }, part2: 101 })], search);
    expect(partial.items[0]).toMatchObject({
      grounding: { kind: 'recipe', ingredients: [{ name: 'Rice', grams: 200, source: { fdcId: 101 } }, { name: 'Mystery sauce', grams: 100, source: null }] },
      nutrients: unknownNutrients, checkReasons: ['portionGuessed', 'recipeEstimate', 'nutrientsUnknown'],
    });
    const known = await recognized([extracted([{ ...dish, recipe: dish.recipe.slice(0, 1) }]), matched({ item1: { fit: 'none', ids: [] }, part2: 101 })], search);
    expect(known.items[0].nutrients).toEqual({ kcal: 260, proteinG: 5.4, carbsG: 56, fatG: 0.6 });
  });

  it('drops a recipe with an unweighed ingredient instead of counting it as 0', async () => {
    const dish = item({ recipe: [{ name: 'Rice', grams: 200 }, { name: 'Oil', grams: 0 }] });
    const { items } = await recognized([extracted([dish]), matched({ item1: { fit: 'none', ids: [] } })], () => [rice]);
    expect(items[0]).toMatchObject({ grounding: { kind: 'unmatched' }, nutrients: unknownNutrients });
    expect(items[0].checkReasons).toContain('nutrientsUnknown');
  });

  it('keeps each ingredient with its own dish', async () => {
    const dishes = [item({ name: 'A', search: 'a', recipe: [{ name: 'Rice', grams: 10 }] }), item({ name: 'B', search: 'b', recipe: [{ name: 'Egg', grams: 20 }, { name: 'Rice', grams: 30 }] })];
    const found: Record<string, object[]> = { rice: [rice], egg: [food(201, 'Egg, boiled')] };
    const { items, queries } = await recognized([extracted(dishes), matched({ part3: 101, part4: 201, part5: 0 })], ({ query }) => found[query] ?? []);
    expect(items.map(({ grounding }) => grounding.kind === 'recipe' ? grounding.ingredients.map(({ source }) => source?.fdcId ?? null) : [])).toEqual([[101], [201, null]]);
    expect(queries.filter(({ query }) => query === 'rice')).toHaveLength(1);
  });

  it('keeps an unmatched single food as unknown and skips the match call without candidates', async () => {
    const { items, calls } = await recognized([extracted([item({ amount: 0, grams: 0 })])]);
    expect(items[0]).toMatchObject({ grounding: { kind: 'unmatched' }, nutrients: unknownNutrients, portion: { amount: null, grams: null }, checkReasons: ['portionGuessed', 'nutrientsUnknown'] });
    expect(calls.model).toHaveLength(1);
  });

  it('shows a nutrient the record does not state as unknown, never 0', async () => {
    const { items } = await recognized([extracted([item({ portionGuessed: false })]), matched({ item1: { fit: 'close', ids: [101] } })], () => [food(101, 'Rice', { nutrients: { 208: 130, 204: 0 } })]);
    expect(items[0].nutrients).toEqual({ kcal: 260, proteinG: null, carbsG: null, fatG: 0 });
    expect(items[0].checkReasons).toEqual(['matchUncertain', 'nutrientsUnknown']);
  });

  it.each([
    ['a household measure', food(301, 'Milk, whole', { measures: [{ disseminationText: '1 cup', gramWeight: 236.588 * 1.03 }] }), 206, []],
    ['a label per 100 ml', food(301, 'Cola', { dataType: 'Branded', servingSizeUnit: 'MLT' }), 200, ['label values are per 100 ml, so 1 ml counts as 1 g']],
    ['the estimated weight otherwise', food(301, 'Milk, whole'), 210, []],
  ])('converts millilitres with %s', async (_, record, grams, assumptions) => {
    const { items } = await recognized([extracted([item({ name: 'Drink', unit: 'mL', grams: 210 })]), matched({ item1: good(301) })], () => [record]);
    expect(items[0].portion).toMatchObject({ amount: 200, unit: 'ml' });
    expect(items[0].portion.grams).toBeCloseTo(grams, 6);
    expect(items[0].assumptions).toEqual(assumptions);
  });

  it('rejects an FDC ID that was not offered', async () => {
    const invented = matched({ item1: good(999) });
    expect((await run([extracted([item()]), invented, invented], () => [rice])).reply.json).toEqual({ error: 'invalidOutput' });
  });
});

describe('explicit outcomes', () => {
  it('returns nothing recognized with the unresolved words', async () => {
    const result = await recognized([extracted([], ['blorp'])]);
    expect(result).toMatchObject({ outcome: 'nothingRecognized', items: [], unresolvedFragments: ['blorp'] });
    expect(result.calls.fdc).toEqual([]);
  });

  it('retries FDC once, then reports the outage', async () => {
    const down = () => new Response('', { status: 503 });
    const { reply, calls } = await run([extracted([item()])], down);
    expect(reply).toMatchObject({ status: 502, json: { error: 'fdcUnavailable' } });
    expect(calls.fdc).toHaveLength(2);
  });

  it('stays within the search limit, items first', async () => {
    const recipe = Array.from({ length: maxSearches }, (_, index) => ({ name: `part ${index}`, grams: 10 }));
    const { queries } = await recognized([extracted([item({ recipe }), item({ search: 'tea' })])]);
    expect(queries).toHaveLength(maxSearches);
    expect(queries.slice(0, 2).map(({ query }) => query)).toEqual(['rice white cooked', 'tea']);
  });
});

describe('request limits', () => {
  it.each([
    ['too much text', { mode: 'sentence', text: 'x'.repeat(proxyLimits.textBodyBytes) }, 'payloadTooLarge'],
    ['too large an image', { mode: 'photo', imageBase64: `/9j/${'A'.repeat(proxyLimits.imageBytes / 3 * 4)}` }, 'payloadTooLarge'],
    ['too large an original image', { mode: 'describe', text: 'x', original: { type: 'photo', imageBase64: `/9j/${'A'.repeat(proxyLimits.imageBytes / 3 * 4)}` } }, 'payloadTooLarge'],
    ['a file that is not a JPEG', { mode: 'photo', imageBase64: 'iVBORw0K' }, 'invalidRequest'],
    ['an unknown field', { mode: 'sentence', text: 'rice', userId: 'x' }, 'invalidRequest'],
    ['an unknown mode', { mode: 'barcode', text: 'rice' }, 'invalidRequest'],
  ])('refuses %s', async (_, body, error) => {
    const calls = stubUpstreams();
    expect((await call(proxyPaths.recognition, { body })).json).toEqual({ error });
    expect(calls.model).toEqual([]);
  });
});

it('sends FDC plain words only', () => {
  expect(normalizeFoodName('  Crème brûlée (Café "X")! +sugar -milk ')).toBe('creme brulee cafe x sugar milk');
  expect(normalizeFoodName('my aunt Synthetic made this wonderful rice dish for us')).toBe('my aunt synthetic made this wonderful rice dish');
  expect(normalizeFoodName('ආප්ප')).toBe('');
});

it('needs a publication date and reads Atwater energy', () => {
  const record = food(1, 'Beans', { dataType: 'Foundation', nutrients: { 203: 5 } });
  const atwater = { ...record, foodNutrients: [...record.foodNutrients, { nutrientNumber: '957', unitName: 'KCAL', value: 90 }] };
  expect(toSnapshot(atwater)?.per100g.kcal).toBe(90);
  expect(toSnapshot({ ...record, publishedDate: undefined })).toBeNull();
});
