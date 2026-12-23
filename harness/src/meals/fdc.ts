import { z } from 'zod';
import { fdcDataTypes, type Nutrients } from '../contract';
import { HarnessStop } from '../files';
import type { FdcRecord } from './meal-set';

const origin = 'https://api.nal.usda.gov/fdc/v1';
const dataType = z.enum(fdcDataTypes);

const searchSchema = z.object({
  foods: z.array(z.object({ fdcId: z.number().int().positive(), description: z.string(), dataType: z.string() })),
});
const abridgedSchema = z.array(z.object({
  fdcId: z.number().int().positive(),
  description: z.string().min(1),
  dataType,
  publicationDate: z.string().min(1),
  foodNutrients: z.array(z.object({ number: z.coerce.string(), amount: z.number().nonnegative().optional() })),
}));

/** Nutrient numbers in order of preference. Foundation records state energy only as Atwater values (958, 957). */
const nutrientNumbers = { kcal: ['208', '958', '957'], proteinG: ['203'], carbsG: ['205'], fatG: ['204'] } as const;

export function per100gFrom(nutrients: readonly { number: string; amount?: number }[]): Nutrients {
  const pick = (numbers: readonly string[]): number | null => {
    for (const number of numbers) {
      const amount = nutrients.find((nutrient) => nutrient.number === number)?.amount;
      if (amount !== undefined) return amount;
    }
    return null;
  };
  return { kcal: pick(nutrientNumbers.kcal), proteinG: pick(nutrientNumbers.proteinG), carbsG: pick(nutrientNumbers.carbsG), fatG: pick(nutrientNumbers.fatG) };
}

export const normalizeFoodName = (name: string): string =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface FdcCandidate { fdcId: number; description: string; dataType: string }
export interface FdcClient {
  search(name: string, branded: boolean): Promise<FdcCandidate[]>;
  records(ids: readonly number[]): Promise<FdcRecord[]>;
}

/** FDC receives a normalized food name or record ids, and nothing else (AI-1). The key travels in a header, never a URL. */
export function createFdcClient(apiKey: string, send: typeof fetch = fetch): FdcClient {
  async function post<Schema extends z.ZodType>(path: string, body: unknown, schema: Schema): Promise<z.infer<Schema>> {
    let response: Response;
    try {
      response = await send(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': apiKey }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(30_000) });
    } catch { throw new HarnessStop('FoodData Central could not be reached'); }
    if (!response.ok) throw new HarnessStop(`FoodData Central answered ${response.status}`);
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new HarnessStop('FoodData Central answered in an unexpected shape');
    return parsed.data;
  }

  return {
    async search(name, branded) {
      const dataTypes = branded ? fdcDataTypes : fdcDataTypes.filter((type) => type !== 'Branded');
      const { foods } = await post('/foods/search', { query: normalizeFoodName(name), dataType: dataTypes, pageSize: 8 }, searchSchema);
      return foods.map(({ fdcId, description, dataType: type }) => ({ fdcId, description, dataType: type }));
    },
    async records(ids) {
      const records: FdcRecord[] = [];
      for (let start = 0; start < ids.length; start += 20) {
        const foods = await post('/foods', { fdcIds: ids.slice(start, start + 20), format: 'abridged', nutrients: Object.values(nutrientNumbers).flat().map(Number) }, abridgedSchema);
        records.push(...foods.map(({ foodNutrients, ...food }) => ({ ...food, per100g: per100gFrom(foodNutrients) })));
      }
      return records;
    },
  };
}
