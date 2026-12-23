import type { NutrientTotals, Nutrients } from './ai-proxy/nutrients';

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
/** One 04:00-bounded day of confirmed Food Entries. Drafts never contribute to `totals`. */
export interface DayIntake {
  day: string;
  entryCount: number;
  /** Drafts whose meal time falls on this day: the day is pending review, never complete. */
  pendingDraftCount: number;
  totals: NutrientTotals;
}
export interface ConfirmedFoodItem {
  /** Local ids, for opening the source; never sent anywhere. */
  itemId: string; entryId: string;
  day: string; mealSlot: MealSlot; name: string; portionText: string; nutrients: Nutrients;
}
/** Inclusive `YYYY-MM-DD` day keys. */
export interface DayRange { from: string; to: string }
