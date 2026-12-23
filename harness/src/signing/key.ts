import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { HarnessStop, outsideGit } from '../files';

/** A software key pinned only in the dev Worker. The iPhone's Secure Enclave key is never involved. */
export const defaultKeyPath = path.join(homedir(), '.motive', 'harness-dev-key.pem');

export interface PublicKeyInfo {
  /** Base64 SPKI DER, the same encoding CryptoKit calls `derRepresentation`. */
  spkiBase64: string;
  /** Lowercase hex SHA-256 of the SPKI DER bytes. */
  fingerprint: string;
}

export function createKey(file: string): KeyObject {
  const target = outsideGit(file, 'The harness key');
  if (existsSync(target)) throw new HarnessStop(`A key already exists at ${target}. Move it away first to replace it.`);
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  writeFileSync(target, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  return privateKey;
}

export function loadKey(file: string): KeyObject {
  const target = outsideGit(file, 'The harness key');
  if (!existsSync(target)) throw new HarnessStop(`No harness key at ${target}. Run "key:create" first.`);
  if (statSync(target).mode & 0o077) throw new HarnessStop(`Other users can read ${target}. Run: chmod 600 "${target}"`);
  const key = createPrivateKey(readFileSync(target));
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new HarnessStop(`${target} is not a P-256 key`);
  return key;
}

export function publicKeyInfo(privateKey: KeyObject): PublicKeyInfo {
  const der = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  return { spkiBase64: der.toString('base64'), fingerprint: createHash('sha256').update(der).digest('hex') };
}
