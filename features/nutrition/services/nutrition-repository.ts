import type { z } from 'zod';
import { parseRows, requireRecord, type SqlConnection } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { NutritionReviewError } from '../nutrition.errors';
import type { LoggedDayMarkValue } from '../nutrition.rules';
import {
  dayKeySchema, latestDueDayRowSchema, loggedDayMarkRowSchema, loggedDayMarkSchema, nutritionEstimateRowSchema, nutritionEstimateSchema, nutritionReviewRowSchema, nutritionReviewSchema,
  type NutritionEstimate, type NutritionReview,
} from '../nutrition.schemas';

/** Data access only; pass the transaction connection to compose. Invalid rows are skipped and counted (DATA-6). */
export function createNutritionRepository(connection?: SqlConnection) {
  const db = () => connection ?? requireRecord();
  const list = async <T>(schema: z.ZodType<T>, sql: string) => {
    try { return parseRows(schema, await db().getAll(sql)); } catch { throw new NutritionReviewError('readFailed'); }
  };
  const write = async <T>(schema: z.ZodType<T>, input: T, work: (value: T) => Promise<void>) => {
    if (!recordWritesAllowed()) throw new NutritionReviewError('recordWritesBlocked');
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new NutritionReviewError('invalidInput');
    try { await work(parsed.data); } catch { throw new NutritionReviewError('writeFailed'); }
  };
  return {
    listMarks: () => list(loggedDayMarkRowSchema, 'SELECT * FROM logged_day_mark ORDER BY day'),
    /** What the rules use of a mark. When it was set plays no part, so a damaged time never loses the owner's answer (DATA-6). */
    listMarkValues: () => list(loggedDayMarkSchema.pick({ day: true, mark: true }), 'SELECT day, mark FROM logged_day_mark'),
    /** Null removes the mark. */
    async setMark(day: string, mark: LoggedDayMarkValue | null, markedAt: number) {
      await write(loggedDayMarkSchema.pick({ day: true, markedAt: true }).extend({ mark: loggedDayMarkSchema.shape.mark.nullable() }), { day, mark, markedAt }, (value) =>
        value.mark === null
          ? db().run('DELETE FROM logged_day_mark WHERE day = ?', [value.day])
          : db().run(`INSERT INTO logged_day_mark (day, mark, marked_at) VALUES (?, ?, ?)
              ON CONFLICT(day) DO UPDATE SET mark = excluded.mark, marked_at = excluded.marked_at`, [value.day, value.mark, value.markedAt]));
    },
    /** Newest first. */
    listReviews: () => list(nutritionReviewRowSchema, 'SELECT * FROM nutrition_review ORDER BY due_day DESC'),
    /** Also counts a review whose row can't be read any more: its period is still used up (DATA-6). */
    async readLatestDueDay(): Promise<string | null> {
      const { rows } = await list(latestDueDayRowSchema, 'SELECT MAX(due_day) AS due_day FROM nutrition_review');
      return rows[0] ?? null;
    },
    /** One entry per unreadable review: its due day, or null when that can't be trusted either. */
    async listUnreadableDueDays(today: string): Promise<(string | null)[]> {
      let rows;
      try { rows = await db().getAll<{ due_day: unknown }>('SELECT * FROM nutrition_review'); } catch { throw new NutritionReviewError('readFailed'); }
      return rows.filter((row) => !nutritionReviewRowSchema.safeParse(row).success).map((row) => {
        const day = dayKeySchema.safeParse(row.due_day);
        return day.success && day.data <= today ? day.data : null;
      });
    },
    async insertReview(review: NutritionReview) {
      await write(nutritionReviewSchema, review, ({ dueDay, ranAt, rawKcal, smoothedKcal, underFloorRaised, ...detail }) =>
        db().run('INSERT INTO nutrition_review (due_day, ran_at, raw_kcal, smoothed_kcal, under_floor_raised, detail_json) VALUES (?, ?, ?, ?, ?, ?)',
          [dueDay, ranAt, rawKcal, smoothedKcal, underFloorRaised ? 1 : 0, JSON.stringify(detail)]));
    },
    async readEstimate() {
      const result = await list(nutritionEstimateRowSchema, 'SELECT * FROM nutrition_estimate');
      return { ...result, estimate: result.rows[0] ?? null };
    },
    async saveEstimate(estimate: NutritionEstimate) {
      await write(nutritionEstimateSchema, estimate, (value) =>
        db().run(`INSERT INTO nutrition_estimate (id, smoothed_kcal, review_due_day, updated_at) VALUES (1, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET smoothed_kcal = excluded.smoothed_kcal, review_due_day = excluded.review_due_day, updated_at = excluded.updated_at`,
        [value.smoothedKcal, value.reviewDueDay, value.updatedAt]));
    },
  };
}
