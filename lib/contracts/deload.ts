import { z } from 'zod';

/**
 * The program's Deload state inside a Plan Version (TRN-10). `plan` writes it when a Deload is applied and
 * clears it on Revert; `workouts` reads it to prescribe sessions. It is frozen at Apply, so a later weekly
 * target edit never changes the number of sessions. Completion is not a plan change, so it is recorded by
 * `workouts` (`deload_completion`), not here.
 */
export const deloadStateSchema = z.object({
  /** The Plan Change #n that started it. */
  changeNumber: z.number().int().positive(),
  sessions: z.number().int().min(1).max(6),
  appliedAt: z.number().int(),
}).strict();
export type DeloadState = z.infer<typeof deloadStateSchema>;
