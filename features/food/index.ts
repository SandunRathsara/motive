import type { ConfirmedFoodItem, DayIntake, DayRange } from '@/lib/contracts/day-intake';
import { notBuilt } from '@/lib/contracts/not-built';
import type { SqlConnection } from '@/lib/persistence';

// CONTRACT STUB (slice 9 replaces the bodies; signatures are pinned for slices 10 and 11).
/** One row per day in the range, including days with no entries. Pass `tx` inside a transaction (nesting is unsupported). */
export const getDayIntakes = (_range: DayRange, _tx?: SqlConnection): Promise<DayIntake[]> => notBuilt('food.getDayIntakes');
export const getConfirmedFoodItems = (_range: DayRange): Promise<ConfirmedFoodItem[]> => notBuilt('food.getConfirmedFoodItems');
export const foodKeys = { all: ['food'] as const, intake: ['food', 'intake'] as const, drafts: ['food', 'drafts'] as const };
