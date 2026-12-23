import { takenTimeFromExif } from './food.exif';

const plus530 = () => 330;
const taken = '2026:11:08 13:05:09';
const utc = Date.UTC(2026, 10, 8, 13, 5, 9);

test.each([
  ['flat, with its own offset', { DateTimeOriginal: taken, OffsetTimeOriginal: '-05:00' }, utc + 5 * 3_600_000],
  ['nested, with its own offset', { '{Exif}': { DateTimeOriginal: taken, OffsetTimeOriginal: '+02:00' } }, utc - 2 * 3_600_000],
  ['no offset: the device offset', { DateTimeOriginal: taken }, utc - 330 * 60_000],
  ['an unusable offset: the device offset', { DateTimeOriginal: taken, OffsetTimeOriginal: 'local' }, utc - 330 * 60_000],
  ['an offset of the wrong type: the device offset', { DateTimeOriginal: taken, OffsetTimeOriginal: 5 }, utc - 330 * 60_000],
])('%s', (_name, exif, expected) => { expect(takenTimeFromExif(exif, plus530)).toBe(expected); });

test.each([
  ['nothing', undefined], ['null', null], ['no capture time', { GPSLatitude: 6.9 }], ['a number', { DateTimeOriginal: 20261108 }],
  ['an unset camera clock', { DateTimeOriginal: '0000:00:00 00:00:00' }], ['an impossible date', { DateTimeOriginal: '2026:02:30 10:00:00' }],
  ['an impossible time', { DateTimeOriginal: '2026:02:03 25:00:00' }], ['another format', { DateTimeOriginal: '2026-11-08T13:05:09' }],
])('%s is unknown', (_name, exif) => { expect(takenTimeFromExif(exif, plus530)).toBeNull(); });

test('uses the offset in force at that local time, not today', () => {
  const change = Date.UTC(2026, 9, 25, 1); // +120 before, +60 from here on
  const offsetAt = (epochMs: number) => epochMs < change ? 120 : 60;
  expect(takenTimeFromExif({ DateTimeOriginal: '2026:10:25 02:30:00' }, offsetAt)).toBe(Date.UTC(2026, 9, 25, 1, 30));
  expect(takenTimeFromExif({ DateTimeOriginal: '2026:10:25 01:30:00' }, offsetAt)).toBe(Date.UTC(2026, 9, 24, 23, 30));
});

test('never reads location', () => {
  const read = jest.fn();
  const exif = { DateTimeOriginal: taken };
  Object.defineProperty(exif, 'GPSLatitude', { enumerable: true, get: read });
  Object.defineProperty(exif, '{GPS}', { enumerable: true, get: read });
  expect(takenTimeFromExif(exif, plus530)).not.toBeNull();
  expect(read).not.toHaveBeenCalled();
});
