import { describe, expect, it } from 'vitest';
import { createDevice } from '../test/support';
import { decodeBase64, derToRawSignature } from './auth';

const integer = (...bytes: number[]) => [0x02, bytes.length, ...bytes];
const der = (...content: number[]) => Uint8Array.from([0x30, content.length, ...content]);
const full = Array.from({ length: 32 }, (_, index) => index + 1);

describe('DER signatures', () => {
  it('pads short integers and drops the sign byte', () => {
    const raw = derToRawSignature(der(...integer(0x00, 0x80, ...full.slice(1)), ...integer(0x05)));
    expect(raw).toEqual(Uint8Array.from([0x80, ...full.slice(1), ...Array<number>(31).fill(0), 0x05]));
  });

  it.each([
    ['empty', new Uint8Array()],
    ['raw instead of DER', Uint8Array.from([...full, ...full])],
    ['trailing bytes', Uint8Array.from([...der(...integer(1), ...integer(2)), 0])],
    ['extra content', der(...integer(1), ...integer(2), 0)],
    ['integer too long', der(...integer(1, ...full), ...integer(2))],
    ['truncated integer', der(...integer(1), 0x02, 5, 1)],
    ['zero-length integer', der(...integer(1), 0x02, 0)],
  ])('refuses %s', (_, value) => { expect(derToRawSignature(value)).toBeNull(); });

  it('reads real signatures of every length', async () => {
    const { sign } = await createDevice();
    for (let index = 0; index < 20; index++) expect(derToRawSignature(decodeBase64(await sign(`message ${index}`)) ?? new Uint8Array())).toHaveLength(64);
  });
});

it('decodes base64 or gives null', () => {
  expect(decodeBase64('AQI=')).toEqual(Uint8Array.from([1, 2]));
  expect(decodeBase64('*')).toBeNull();
});
