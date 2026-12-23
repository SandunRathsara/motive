import { requireNativeModule } from 'expo';
import { z } from 'zod';

const hex = (bytes: number) => z.string().regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`));
const proxyKeySchema = z.object({
  /** Base64 DER SubjectPublicKeyInfo: the exact value pinned in the Worker. */
  publicKey: z.base64().min(1),
  /** Lowercase hex SHA-256 of the DER public key. */
  fingerprint: hex(32),
  /** True only in a verification build without a Secure Enclave. */
  software: z.boolean(),
}).strict();
export type ProxyKey = z.infer<typeof proxyKeySchema>;

const codes = { E_PROXY_KEY_UNAVAILABLE: 'unavailable', E_PROXY_KEY_KEYCHAIN: 'keychain', E_PROXY_KEY_CRYPTO: 'failed' } as const;
export type ProxyKeyErrorCode = typeof codes[keyof typeof codes];
/** `unavailable`: no Secure Enclave, or a binary without the module. Never carries a native message. */
export class ProxyKeyError extends Error {
  constructor(readonly code: ProxyKeyErrorCode) { super(code); this.name = 'ProxyKeyError'; }
}

interface NativeProxyKeyModule {
  load(): Promise<unknown>;
  sign(canonical: string): Promise<unknown>;
  sha256(text: string): Promise<unknown>;
  nonce(): Promise<unknown>;
  destroy(): Promise<void>;
  exists(): Promise<unknown>;
}
export interface ProxyKeyAdapter {
  /** Loads this install's key, creating it on first use. */
  load(): Promise<ProxyKey>;
  sign(canonical: string): Promise<string>;
  sha256(text: string): Promise<string>;
  nonce(): Promise<string>;
  destroy(): Promise<void>;
  /** Rejects when absence can't be verified. */
  exists(): Promise<boolean>;
}

const nativeErrorSchema = z.object({ code: z.enum(['E_PROXY_KEY_UNAVAILABLE', 'E_PROXY_KEY_KEYCHAIN', 'E_PROXY_KEY_CRYPTO']) });

/** The only loader of the key module. It resolves on use, so web, Jest and old binaries can import it. */
export function createNativeProxyKey(): ProxyKeyAdapter {
  const call = async <T>(schema: z.ZodType<T>, work: (native: NativeProxyKeyModule) => Promise<unknown>): Promise<T> => {
    let native: NativeProxyKeyModule;
    try { native = requireNativeModule<NativeProxyKeyModule>('MotiveProxyKey'); } catch { throw new ProxyKeyError('unavailable'); }
    try { return schema.parse(await work(native)); } catch (error) {
      const known = nativeErrorSchema.safeParse(error);
      throw new ProxyKeyError(known.success ? codes[known.data.code] : 'failed');
    }
  };
  return {
    load: () => call(proxyKeySchema, (native) => native.load()),
    sign: (canonical) => call(z.base64().min(1), (native) => native.sign(canonical)),
    sha256: (text) => call(hex(32), (native) => native.sha256(text)),
    nonce: () => call(hex(16), (native) => native.nonce()),
    destroy: () => call(z.unknown().transform(() => undefined), (native) => native.destroy()),
    exists: () => call(z.boolean(), (native) => native.exists()),
  };
}
