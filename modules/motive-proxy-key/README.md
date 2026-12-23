# MotiveProxyKey

iOS-only local Expo module for AI-1 request signing (`docs/TECH_STACK.md` §6, app-side amendment). Only `lib/native/proxy-key.ts` may load it.

- `load(): Promise<{ publicKey, fingerprint, software }>` loads this install's P-256 key, creating it on first use. `publicKey` is the base64 DER SubjectPublicKeyInfo; `fingerprint` is the lowercase hex SHA-256 of those DER bytes.
- `sign(canonical): Promise<string>` returns a base64 DER ECDSA signature over the UTF-8 bytes, hashed with SHA-256. It never prompts.
- `sha256(text): Promise<string>` and `nonce(): Promise<string>` (128 random bits) return lowercase hex.
- `destroy(): Promise<void>` and `exists(): Promise<boolean>` are the delete-all step and its verification. `exists` rejects when absence can't be verified.

The private key never leaves the Secure Enclave. Its encrypted handle is a this-device-only Keychain item, readable after first unlock and never synchronized. Keychain items outlive an uninstall, so a `UserDefaults` marker identifies the install: without it, any surviving handle is discarded and a new key is made.

Where there is no Secure Enclave, calls reject with `E_PROXY_KEY_UNAVAILABLE`, except in the verification bundle, which falls back to a software key. The bundle identifier is checked natively. Other codes are `E_PROXY_KEY_KEYCHAIN` and `E_PROXY_KEY_CRYPTO`. An unsigned simulator build may have no Keychain access and then reports `E_PROXY_KEY_KEYCHAIN`.

Check the fingerprint of a shared key on a Mac: `base64 -d <<< "$KEY" | shasum -a 256`.

Secure Enclave, Keychain and reinstall behaviour need a real device; mocks are not evidence.
