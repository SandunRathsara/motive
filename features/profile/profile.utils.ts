import { dayKey, type OffsetAt } from '@/lib/utils/time';

/** ONB-5: the recorded age plus whole calendar years since it was recorded. A clock set back never lowers it. */
export function currentAge(recordedAge: number, recordedAt: number, now: number, offsetAt?: OffsetAt): number {
  const from = dayKey(recordedAt, offsetAt);
  const to = dayKey(now, offsetAt);
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4)) - (to.slice(5) < from.slice(5) ? 1 : 0);
  return recordedAge + Math.max(0, years);
}
