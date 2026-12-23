import type { FoodOwner } from '../food.schemas';

/** `all`, `intake` and `drafts` are pinned for slices 10 and 11; every food read sits under `all`. */
export const foodKeys = {
  all: ['food'] as const,
  intake: ['food', 'intake'] as const,
  drafts: ['food', 'drafts'] as const,
  today: (day: string) => ['food', 'intake', 'today', day] as const,
  day: (day: string, today: string) => ['food', 'intake', 'day', day, today] as const,
  review: (owner: FoodOwner) => ['food', owner.kind === 'draft' ? 'drafts' : 'entries', owner.id] as const,
};
