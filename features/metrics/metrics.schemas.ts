import { z } from 'zod';

/**
 * `set_logging` is one per set commit; `set_edit` is an edit after save, counted but kept out of medians (§10b).
 * A meal's Active Input Time carries its capture type, correction count and "left and resumed" in the event type
 * (DATA-8 has no other column for them); `food_active_input` stays valid for rows of earlier builds.
 * `capture_to_confirmed_*` is that meal's Active Input Time plus its recognition wait, summed at Confirm because no row
 * identifies its meal. It overlaps the other two, so it never enters the daily input total.
 */
const timedType = z.enum([
  'food_active_input',
  'food_photo_0_corrections', 'food_photo_1_correction', 'food_photo_2_plus_corrections', 'food_photo_resumed',
  'food_sentence_0_corrections', 'food_sentence_1_correction', 'food_sentence_2_plus_corrections', 'food_sentence_resumed',
  'recognition_wait', 'recognition_timeout', 'recognition_failed', 'capture_to_confirmed_photo', 'capture_to_confirmed_sentence',
  'set_logging', 'set_edit',
]);
/** Current Gate Metrics vocabulary, in display order. Later slices append event types. */
export const metricEventTypes = [...timedType.options, 'unclean_exit'] as const;
export type MetricEventType = typeof metricEventTypes[number];
const duration = z.number().int().nonnegative();
export const metricEventSchema = z.discriminatedUnion('event_type', [
  z.object({ event_type: z.literal('unclean_exit') }).strict(),
  z.object({ event_type: timedType, duration_ms: duration }).strict(),
]);
const stamp = {
  id: z.uuid(),
  build: z.string().min(1).max(128),
  recorded_at: z.number().int().nonnegative(),
};
export const metricRowSchema = z.discriminatedUnion('event_type', [
  z.object({ ...stamp, event_type: z.literal('unclean_exit'), duration_ms: z.null() }).strict(),
  z.object({ ...stamp, event_type: timedType, duration_ms: duration }).strict(),
]);
export type MetricEvent = z.infer<typeof metricEventSchema>;
export type MetricRow = z.infer<typeof metricRowSchema>;
