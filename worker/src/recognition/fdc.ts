import { z } from 'zod';
import { fdcDataTypes, proxyLimits, type FdcSnapshot, type Nutrients } from '../../../lib/contracts/ai-proxy';
import { WorkerError } from '../errors';

const genericTypes = ['Survey (FNDDS)', 'Foundation', 'SR Legacy'] as const;
const timeoutMs = 10_000;
/** Free Workers allow 50 subrequests: this many searches with a retry each, plus four model calls, stays under it. */
export const maxSearches = 22;

const foodSchema = z.object({
  fdcId: z.number().int().positive(),
  description: z.string().trim().min(1),
  dataType: z.enum(fdcDataTypes),
  brandName: z.string().nullish(),
  brandOwner: z.string().nullish(),
  publishedDate: z.string().optional(),
  publicationDate: z.string().optional(),
  servingSizeUnit: z.string().optional(),
  foodNutrients: z.array(z.object({ nutrientNumber: z.coerce.string(), unitName: z.string().optional(), value: z.number().optional() })),
  foodMeasures: z.array(z.object({ disseminationText: z.string().optional(), gramWeight: z.number().optional() })).optional(),
});
type FdcFood = z.infer<typeof foodSchema>;
const searchSchema = z.object({ foods: z.array(z.unknown()) });

/** Only this leaves for FDC: lowercase ASCII words, with no punctuation, search operator or leftover sentence. */
export function normalizeFoodName(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9% ]+/g, ' ').trim().split(/\s+/).slice(0, 8).join(' ').slice(0, 80).trim();
}

function amount(food: FdcFood, unit: string, ...numbers: string[]): number | null {
  for (const number of numbers) {
    const value = food.foodNutrients.find((nutrient) => nutrient.nutrientNumber === number && nutrient.unitName?.toUpperCase() === unit)?.value;
    if (value !== undefined && value >= 0) return value;
  }
  return null;
}

/** Search results state nutrients per 100 g. Energy is 208; newer Foundation records carry Atwater values 958 or 957 instead. */
const nutrientsOf = (food: FdcFood): Nutrients => ({
  kcal: amount(food, 'KCAL', '208', '958', '957'), proteinG: amount(food, 'G', '203'), carbsG: amount(food, 'G', '205'), fatG: amount(food, 'G', '204'),
});

const volumesMl: Record<string, number> = { cup: 236.588, 'fl oz': 29.5735, tablespoon: 14.7868, teaspoon: 4.92892 };

function gramsPerMl(food: FdcFood): number | null {
  // A Branded record sold by volume states nutrients per 100 ml. Counting 1 ml as 1 g keeps millilitre portions exact.
  if (food.dataType === 'Branded') return /^ml/i.test(food.servingSizeUnit?.trim() ?? '') ? 1 : null;
  for (const { disseminationText, gramWeight } of food.foodMeasures ?? []) {
    const unit = /^1 (cup|fl oz|tablespoon|teaspoon)\b/i.exec(disseminationText ?? '')?.[1]?.toLowerCase();
    if (unit && gramWeight && gramWeight > 0) return gramWeight / volumesMl[unit];
  }
  return null;
}

/** Null for a record without a publication date: its provenance would be incomplete (FOOD-10). */
export function toSnapshot(value: unknown): FdcSnapshot | null {
  const food = foodSchema.safeParse(value).data;
  const publicationVersion = food?.publishedDate || food?.publicationDate;
  if (!food || !publicationVersion) return null;
  return { fdcId: food.fdcId, description: food.description, dataType: food.dataType, publicationVersion, per100g: nutrientsOf(food), gramsPerMl: gramsPerMl(food) };
}

/** The brand helps to match but isn't part of the stored snapshot. */
export interface Candidate { source: FdcSnapshot; brand: string | null }

export function toCandidate(value: unknown): Candidate | null {
  const source = toSnapshot(value);
  const { brandName, brandOwner } = foodSchema.safeParse(value).data ?? {};
  return source && { source, brand: [brandName, brandOwner].filter(Boolean).join(', ') || null };
}

async function searchOnce(apiKey: string, query: string, dataType: readonly string[], pageSize: number): Promise<Candidate[] | null> {
  try {
    const response = await fetch('https://api.nal.usda.gov/fdc/v1/foods/search', {
      method: 'POST',
      // The key goes in a header, never in a URL: https://api.data.gov/docs/developer-manual/ documents it for every data.gov key.
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({ query, dataType, pageSize }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const parsed = searchSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    const found = parsed.data.foods.map(toCandidate).filter((food) => food !== null);
    // Some Foundation records have no energy value. Offer them only when nothing better came back.
    const withEnergy = found.filter(({ source }) => source.per100g.kcal !== null);
    return withEnergy.length ? withEnergy : found;
  } catch { return null; }
}

export interface FoodSearch { (name: string, options: { brand: string | null; limit: number }): Promise<Candidate[]> }

/** One recognition's searches. Repeated names share a request within it; nothing outlives it, so there is no cache. */
export function createFoodSearch(apiKey: string): FoodSearch {
  const running = new Map<string, Promise<Candidate[]>>();

  async function search(query: string, dataType: readonly string[], limit: number): Promise<Candidate[]> {
    for (let attempt = 0; attempt <= proxyLimits.retries; attempt++) {
      const found = await searchOnce(apiKey, query, dataType, limit);
      if (found) return found;
    }
    throw new WorkerError('fdcUnavailable');
  }

  function once(query: string, dataType: readonly string[], limit: number): Promise<Candidate[]> {
    const key = `${dataType[0]}|${limit}|${query}`;
    const existing = running.get(key);
    if (existing) return existing;
    // Past the limit a food simply has no candidates, so it ends as unknown instead of failing the meal.
    if (!query || running.size >= maxSearches) return Promise.resolve([]);
    const started = search(query, dataType, limit);
    running.set(key, started);
    return started;
  }

  return async (name, { brand, limit }) => {
    const query = normalizeFoodName(name);
    const [branded, generic] = await Promise.all([
      brand && query ? once(normalizeFoodName(`${brand} ${query}`), ['Branded'], limit) : [],
      once(query, genericTypes, limit),
    ]);
    return [...branded, ...generic];
  };
}
