import { stripJpegMetadata } from './jpeg';

const segment = (marker: number, ...payload: number[]) => [0xff, marker, 0, payload.length + 2, ...payload];
const text = (value: string) => [...value].map((char) => char.charCodeAt(0));
const soi = [0xff, 0xd8];
const eoi = [0xff, 0xd9];
const jfif = segment(0xe0, ...text('JFIF'), 0);
const tables = segment(0xdb, 1, 2, 3);
const frame = segment(0xc0, 8, 0, 1, 0, 1);
// Stuffed 0xff00, a restart marker, and bytes that only look like metadata markers after unstuffing.
const scan = [...segment(0xda, 1, 0), 0x12, 0xff, 0x00, 0xe1, 0xff, 0xd0, 0x34];
const metadata = [segment(0xe1, ...text('Exif GPS')), segment(0xe2, ...text('ICC')), segment(0xed, ...text('IPTC')), segment(0xef, 9), segment(0xfe, ...text('note'))];
const strip = (...parts: number[][]) => [...stripJpegMetadata(Uint8Array.from(parts.flat()))];

test('drops every metadata segment and keeps the picture byte for byte', () => {
  expect(strip(soi, jfif, ...metadata, tables, metadata[0], frame, scan, eoi)).toEqual([soi, jfif, tables, frame, scan, eoi].flat());
});
test('a clean picture is unchanged', () => {
  const clean = [soi, jfif, tables, frame, scan, eoi];
  expect(strip(...clean)).toEqual(clean.flat());
});
test('drops metadata between scans and an appended second image', () => {
  const second = [soi, metadata[0], tables, scan, eoi].flat();
  expect(strip(soi, tables, scan, metadata[0], tables, scan, eoi, second)).toEqual([soi, tables, scan, tables, scan, eoi].flat());
});
test('skips fill bytes before a dropped segment', () => {
  expect(strip(soi, [0xff, 0xff], metadata[0], tables, scan, eoi)).toEqual([soi, tables, scan, eoi].flat());
});
test.each([
  ['empty', []], ['a PNG', [0x89, 0x50, 0x4e, 0x47]], ['no picture', [...soi, ...metadata[0], ...eoi]],
  ['a truncated segment', [...soi, 0xff, 0xe1, 0x40, 0x00, 1]], ['a zero-length segment', [...soi, 0xff, 0xe1, 0, 0, ...scan]],
  ['garbage between segments', [...soi, 0x01, ...tables, ...scan]], ['a header only', soi], ['a cut-off marker', [...soi, 0xff]],
])('%s is refused', (_name, bytes: number[]) => {
  expect(() => stripJpegMetadata(Uint8Array.from(bytes))).toThrow('invalidJpeg');
});
