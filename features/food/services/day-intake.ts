import { z } from 'zod';
import { sumNutrients, unknownNutrients, type Nutrients } from '@/lib/contracts/ai-proxy';
import type { ConfirmedFoodItem, DayIntake, DayRange } from '@/lib/contracts/day-intake';
import { requireRecord, type SqlConnection } from '@/lib/persistence';
import { FoodError } from '../food.errors';
import { itemNutrients, portionLabel } from '../food.rules';
import type { EntryWithItems } from '../food.schemas';
import { createFoodRepository } from './food-repository';

const dayRangeSchema = z.object({ from: z.iso.date(), to: z.iso.date() }).refine((range) => range.from <= range.to);

function validRange(range: DayRange): DayRange {
  const parsed = dayRangeSchema.safeParse(range);
  if (!parsed.success) throw new FoodError('invalidState');
  return parsed.data;
}
/** Calendar days stepped in UTC, so a DST change can't skip or repeat one. */
function daysOf({ from, to }: DayRange): string[] {
  const days: string[] = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += 86_400_000) days.push(new Date(time).toISOString().slice(0, 10));
  return days;
}

const unknowns = (count: number): Nutrients[] => Array.from({ length: count }, () => unknownNutrients);
/** One unknown per unreadable item, and one for an entry with nothing to show: a total never drops silently. */
function entryParts({ items, skippedCount }: EntryWithItems): Nutrients[] {
  return [...items.map(itemNutrients), ...unknowns(items.length ? skippedCount : Math.max(skippedCount, 1))];
}

/** One row per calendar day, empty days included; days and entries come from the same snapshot of the record. */
export async function getDayIntakes(range: DayRange, tx?: SqlConnection): Promise<DayIntake[]> {
  const valid = validRange(range);
  const load = async (db: SqlConnection) => {
    const repository = createFoodRepository(db);
    return { listed: await repository.listEntries(valid), counts: await repository.countDays(valid) };
  };
  try {
    const { listed, counts } = await (tx ? load(tx) : requireRecord().transaction(load));
    const byDay = new Map<string, EntryWithItems[]>();
    for (const row of listed.rows) byDay.set(row.entry.day, [...(byDay.get(row.entry.day) ?? []), row]);
    return daysOf(valid).map((day) => {
      const entries = byDay.get(day) ?? [];
      const entryCount = counts.entries.get(day) ?? 0;
      return {
        day, entryCount, pendingDraftCount: counts.pendingDrafts.get(day) ?? 0,
        totals: sumNutrients([...entries.flatMap(entryParts), ...unknowns(entryCount - entries.length)]),
      };
    });
  } catch (error) {
    if (error instanceof FoodError) throw error;
    throw new FoodError('readFailed');
  }
}

/** Confirmed line items by meal time; every day's when `range` is left out. Unreadable ones are left out here; `getDayIntakes` counts them as unknown. */
export async function getConfirmedFoodItems(range?: DayRange): Promise<ConfirmedFoodItem[]> {
  const { rows } = await createFoodRepository().listEntries(range && validRange(range));
  return rows.flatMap(({ entry, items }) => items.map((item) => ({
    itemId: item.id, entryId: entry.id, day: entry.day, mealSlot: entry.mealSlot,
    name: item.name, portionText: portionLabel(item), nutrients: itemNutrients(item),
  })));
}
