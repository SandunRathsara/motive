/**
 * Drops every APP1–APP15 and comment segment (EXIF, GPS, XMP, IPTC, ICC) and anything after the image,
 * where some encoders append a second one with its own metadata. The compressed pixels are untouched.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const invalid = () => new Error('invalidJpeg');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw invalid();
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  let scanned = false;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) throw invalid();
    // Any number of 0xff fill bytes may precede a marker.
    while (bytes[at + 1] === 0xff) at++;
    const marker = bytes[at + 1];
    if (marker === 0xd9) {
      kept.push(bytes.subarray(at, at + 2));
      break;
    }
    const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
    if (marker === undefined || marker < 0xc0 || !(end >= at + 4) || end > bytes.length) throw invalid();
    if (marker === 0xda) {
      // Compressed data runs to the next real marker; 0xff00 is data and 0xffd0–0xffd7 are restarts within it.
      let next = bytes.indexOf(0xff, end);
      while (next !== -1 && next + 1 < bytes.length && (bytes[next + 1] === 0 || (bytes[next + 1] >= 0xd0 && bytes[next + 1] <= 0xd7))) {
        next = bytes.indexOf(0xff, next + 2);
      }
      const stop = next === -1 || next + 1 >= bytes.length ? bytes.length : next;
      kept.push(bytes.subarray(at, stop));
      scanned = true;
      at = stop;
      continue;
    }
    if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) kept.push(bytes.subarray(at, end));
    at = end;
  }
  if (!scanned) throw invalid();
  const result = new Uint8Array(kept.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of kept) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
