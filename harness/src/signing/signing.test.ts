import assert from 'node:assert/strict';
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { canonicalRequest, proxyPaths } from '../contract';
import { createClient, signedHeaders, workerOrigin } from './client';
import { createKey, loadKey, publicKeyInfo } from './key';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const usageHeader = JSON.stringify({ provider: 'openai', model: 'm', promptHash: 'h', inputTokens: 1, outputTokens: 1, costUsd: 0.01 });

test('signs the canonical request in a form the pinned SPKI key verifies', () => {
  const headers = signedHeaders(privateKey, { method: 'POST', path: proxyPaths.coaching, body: '{"a":1}', timestampMs: 1_700_000_000_000, nonce: 'n'.repeat(32) });
  const bodyHash = createHash('sha256').update('{"a":1}').digest('hex');
  assert.equal(headers['x-motive-body-sha256'], bodyHash);
  const pinned = createPublicKey({ key: Buffer.from(publicKeyInfo(privateKey).spkiBase64, 'base64'), type: 'spki', format: 'der' });
  const canonical = canonicalRequest({ method: 'POST', path: proxyPaths.coaching, bodyHash, timestamp: '1700000000000', nonce: 'n'.repeat(32) });
  const signature = Buffer.from(headers['x-motive-signature'], 'base64');
  assert.ok(verify('sha256', Buffer.from(canonical), pinned, signature));
  assert.ok(!verify('sha256', Buffer.from(`${canonical}x`), pinned, signature));
});

test('keeps the key private and outside Git', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'motive-key-'));
  try {
    const file = path.join(directory, 'keys', 'dev.pem');
    const created = createKey(file);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(publicKeyInfo(loadKey(file)).fingerprint, publicKeyInfo(created).fingerprint);
    assert.throws(() => createKey(file), /already exists/);
    mkdirSync(path.join(directory, 'repo', '.git'), { recursive: true });
    assert.throws(() => createKey(path.join(directory, 'repo', 'keys', 'dev.pem')), /outside a Git repository/);
  } finally { rmSync(directory, { recursive: true }); }
});

test('accepts only https Workers, or a local one', () => {
  assert.equal(workerOrigin('https://dev.example.com/path'), 'https://dev.example.com');
  assert.equal(workerOrigin('http://localhost:8787'), 'http://localhost:8787');
  assert.throws(() => workerOrigin('http://dev.example.com'), /https/);
});

test('corrects a skewed clock once, with a fresh nonce', async () => {
  const sent: Headers[] = [];
  const client = createClient({
    workerUrl: 'https://dev.example.com', key: privateKey, now: () => 1_000,
    fetch: async (_url, init) => {
      sent.push(new Headers(init?.headers));
      return sent.length === 1 ? Response.json({ error: 'clockSkew', serverTimeMs: 400_000 }, { status: 401 }) : Response.json({ fine: true }, { headers: { 'x-motive-usage': usageHeader } });
    },
  });
  const result = await client.call(proxyPaths.recognition, '{}', 'openai', 1_000);
  assert.ok(result.ok);
  assert.equal(result.usage?.costUsd, 0.01);
  assert.equal(sent[1].get('x-motive-timestamp'), '400000');
  assert.equal(sent[1].get('x-motive-provider'), 'openai');
  assert.notEqual(sent[0].get('x-motive-nonce'), sent[1].get('x-motive-nonce'));
});

test('maps every kind of failure to a typed code', async () => {
  const outcome = async (respond: typeof fetch) => {
    const result = await createClient({ workerUrl: 'https://dev.example.com', key: privateKey, fetch: respond }).call(proxyPaths.coaching, '{}', 'anthropic', 1_000);
    return result.ok ? 'ok' : result.error;
  };
  assert.equal(await outcome(async () => Response.json({ error: 'refusal' }, { status: 422 })), 'refusal');
  assert.equal(await outcome(async () => new Response('<html>', { status: 520 })), 'offline');
  assert.equal(await outcome(async () => { throw new TypeError('fetch failed'); }), 'offline');
  assert.equal(await outcome(async () => { throw new DOMException('late', 'TimeoutError'); }), 'timeout');
});
