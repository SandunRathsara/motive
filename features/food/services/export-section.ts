import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { acceptedGrams, effectiveCheckReasons, itemNutrients, portionLabel } from '../food.rules';
import { draftStates, type FoodDraft, type FoodEntry, type FoodItem } from '../food.schemas';
import { createFoodRepository } from './food-repository';

/** Derived nutrients sit beside the snapshots they come from, so every exported number can be traced (FOOD-10). */
const exportItem = (item: FoodItem) => ({
  id: item.id, name: item.name, preparation: item.preparation,
  acceptedPortion: {
    text: portionLabel(item), multiplier: item.multiplier, exactAmount: item.exactAmount, unit: item.portion.unit, grams: acceptedGrams(item),
  },
  estimatedPortion: item.portion,
  nutrients: itemNutrients(item),
  assumptions: item.assumptions, checkReasons: effectiveCheckReasons(item), userEdited: item.userEdited,
  /** The FDC snapshot of a direct match, or the typical recipe with one snapshot per ingredient. */
  grounding: item.grounding,
  alternatives: item.alternatives,
});

const exportMeal = (meal: FoodDraft | FoodEntry) => ({
  id: meal.id, captureType: meal.captureType, text: meal.text, describedText: meal.describedText,
  mealTime: toIsoWithOffset(meal.mealTime), day: meal.day, mealSlot: meal.mealSlot, mealSlotEdited: meal.mealSlotEdited,
  warningSign: meal.warningSign, escalationId: meal.escalationId,
});

const exportedStates = draftStates.filter((state) => state !== 'discardPending');

/** Entries with full provenance, and pending drafts as text with an opaque photo reference (DATA-4). */
export const foodExportSection: ExportSection = {
  key: 'food', version: 1, owner: 'food',
  tables: ['food_draft', 'food_entry', 'food_item', 'food_item_source', 'food_item_alternative', 'food_fragment'],
  async read(tx) {
    const repository = createFoodRepository(tx);
    const entries = await repository.listEntries();
    const drafts = await repository.listDrafts({ states: exportedStates });
    let skippedCount = entries.skippedCount + drafts.skippedCount;
    const records: unknown[] = entries.rows.map(({ entry, items, skippedCount: skippedItems }) => {
      skippedCount += skippedItems;
      return { kind: 'entry', ...exportMeal(entry), confirmedAt: toIsoWithOffset(entry.confirmedAt), items: items.map(exportItem) };
    });
    for (const { id } of drafts.rows) {
      const found = await repository.readDraft(id);
      if (!found) continue;
      const { draft, items, fragments } = found;
      skippedCount += found.skippedCount;
      records.push({
        kind: 'draft', ...exportMeal(draft), capturedAt: toIsoWithOffset(draft.capturedAt), state: draft.state, photo: draft.photoRef,
        items: items.map(exportItem), fragments: fragments.map(({ text }) => text),
      });
    }
    return { records, skippedCount };
  },
};
