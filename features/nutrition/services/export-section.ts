import type { ExportSection } from '@/lib/contracts/export-section';
import { toIsoWithOffset } from '@/lib/utils/time';
import { createNutritionRepository } from './nutrition-repository';

/** Evidence Snapshots ride in the Plan Change section, not here. */
export const nutritionExportSection = {
  key: 'nutrition', version: 1, owner: 'nutrition', tables: ['logged_day_mark', 'nutrition_review', 'nutrition_estimate'],
  async read(tx) {
    const repository = createNutritionRepository(tx);
    const marks = await repository.listMarks();
    const reviews = await repository.listReviews();
    const estimates = await repository.readEstimate();
    return { records: [
      ...marks.rows.map(({ markedAt, ...mark }) => ({ kind: 'loggedDayMark' as const, ...mark, markedAt: toIsoWithOffset(markedAt) })),
      ...reviews.rows.map(({ ranAt, version, ...review }) => ({ kind: 'nutritionReview' as const, detailVersion: version, ...review, ranAt: toIsoWithOffset(ranAt) })),
      ...estimates.rows.map(({ updatedAt, ...estimate }) => ({ kind: 'expenditureEstimate' as const, ...estimate, updatedAt: toIsoWithOffset(updatedAt) })),
    ], skippedCount: marks.skippedCount + reviews.skippedCount + estimates.skippedCount };
  },
} satisfies ExportSection;
