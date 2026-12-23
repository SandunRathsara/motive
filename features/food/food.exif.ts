import { z } from 'zod';
import { deviceOffset, type OffsetAt } from '@/lib/utils/time';

/** Only the two capture-time fields are named, so every other key, location included, is dropped unread. */
const captureTimeSchema = z.object({
  DateTimeOriginal: z.string(),
  OffsetTimeOriginal: z.string().optional().catch(undefined),
});
const exifSchema = z.union([captureTimeSchema, z.object({ '{Exif}': captureTimeSchema }).transform((value) => value['{Exif}'])]);

function offsetMinutes(text: string | undefined): number | null {
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(text?.trim() ?? '');
  if (!match) return null;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return minutes > 14 * 60 ? null : match[1] === '-' ? -minutes : minutes;
}

/** When a library photo was taken, in epoch ms; null when the photo doesn't say. */
export function takenTimeFromExif(exif: unknown, offsetAt: OffsetAt = deviceOffset): number | null {
  const parsed = exifSchema.safeParse(exif);
  if (!parsed.success) return null;
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(parsed.data.DateTimeOriginal.trim());
  if (!match) return null;
  const local = `${match[1]}-${match[2]}-${match[3]}T${match[4]}`;
  const localMs = Date.parse(`${local}Z`);
  // Cameras write "0000:00:00" for an unset clock, and Date rolls some impossible dates over.
  if (Number.isNaN(localMs) || localMs <= 0 || new Date(localMs).toISOString().slice(0, 19) !== local) return null;
  const stated = offsetMinutes(parsed.data.OffsetTimeOriginal);
  if (stated !== null) return localMs - stated * 60_000;
  // The offset depends on the instant we're looking for: refine the first guess once, for days when it changes.
  const guess = localMs - offsetAt(localMs) * 60_000;
  return localMs - offsetAt(guess) * 60_000;
}
