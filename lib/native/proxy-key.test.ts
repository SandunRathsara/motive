import { requireNativeModule } from 'expo';
import { createNativeProxyKey } from './proxy-key';

jest.mock('expo', () => ({ requireNativeModule: jest.fn() }));
const loadModule = jest.mocked(requireNativeModule);
const key = { publicKey: 'AAAA', fingerprint: 'ab'.repeat(32), software: false };
beforeEach(() => { loadModule.mockReset(); });

test('valid bridge values pass through', async () => {
  loadModule.mockReturnValue({ load: async () => key, nonce: async () => 'cd'.repeat(16), exists: async () => false, destroy: async () => undefined });
  const adapter = createNativeProxyKey();
  await expect(adapter.load()).resolves.toEqual(key);
  await expect(adapter.nonce()).resolves.toBe('cd'.repeat(16));
  await expect(adapter.exists()).resolves.toBe(false);
  await expect(adapter.destroy()).resolves.toBeUndefined();
});

test.each([
  { ...key, publicKey: '' }, { ...key, publicKey: 'not base64!' }, { ...key, fingerprint: 'AB'.repeat(32) }, { ...key, software: 'no' }, { ...key, privateKey: 'x' },
])('a malformed key is a typed failure: %j', async (value) => {
  loadModule.mockReturnValue({ load: async () => value });
  await expect(createNativeProxyKey().load()).rejects.toMatchObject({ code: 'failed' });
});

test.each([
  ['E_PROXY_KEY_UNAVAILABLE', 'unavailable'], ['E_PROXY_KEY_KEYCHAIN', 'keychain'], ['E_PROXY_KEY_CRYPTO', 'failed'], ['SOMETHING_ELSE', 'failed'],
])('%s becomes %s without the native message', async (code, expected) => {
  loadModule.mockReturnValue({ sign: async () => { throw Object.assign(new Error('native detail'), { code }); } });
  await expect(createNativeProxyKey().sign('text')).rejects.toMatchObject({ code: expected, message: expected });
});

test('a missing module is unavailable, and absence of the key is never assumed from it', async () => {
  loadModule.mockImplementation(() => { throw new Error('missing'); });
  const adapter = createNativeProxyKey();
  await expect(adapter.load()).rejects.toMatchObject({ code: 'unavailable' });
  await expect(adapter.exists()).rejects.toMatchObject({ code: 'unavailable' });
});
