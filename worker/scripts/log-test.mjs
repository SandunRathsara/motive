import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign as signBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fail, signedHeaders, workerOrigin } from './signing.mjs';

// AI-1's synthetic log test. Everything sent here is fake; worker/README.md, "Synthetic log test", has the full procedure.
const keyFile = fileURLToPath(new URL('../log-test.private', import.meta.url));
const [url] = process.argv.slice(2);

if (url === 'keygen') {
  if (existsSync(keyFile)) fail(`${keyFile} already exists. Delete it first to make a new key.`);
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  process.stdout.write(`Throwaway public key, for ENROLLED_PUBLIC_KEYS:\n${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}\n`);
  process.exit(0);
}

const origin = workerOrigin(url);
if (!origin) fail('Usage: npm run log-test -- keygen\n       npm run log-test -- https://<worker host>');
if (!existsSync(keyFile)) fail('Run "npm run log-test -- keygen" and pin the printed key first.');
const privateKey = createPrivateKey(readFileSync(keyFile));
const sign = (text) => signBytes('sha256', Buffer.from(text), privateKey).toString('base64');

const id = randomBytes(6).toString('hex').toUpperCase();
const bodyMarker = `MOTIVE-BODY-${id}`;
const headerMarker = `MOTIVE-HEADER-${id}`;
const coverage = { known: 0, of: 1 };
const coaching = {
  question: `Synthetic log test ${bodyMarker}`,
  turns: [],
  context: {
    asOf: '2026-01-01',
    units: { weight: 'kg', sleep: 'min', hrv: 'ms', restingHeartRate: 'bpm', energy: 'kcal', macros: 'g' },
    days: [],
    coverage: { weight: coverage, sleep: coverage, hrv: coverage, restingHeartRate: coverage, loggedDays: coverage },
    plan: { ref: 'e1', goal: 'maintenance', ratePresetPctPerWeek: null, kcalTarget: 2000, proteinFloorG: 100, weeklySessionTarget: 3, sessionsThisWeek: 0, ageYears: null },
    nutrition: null, food: [], training: [], planChange: null,
  },
};
const sentence = { mode: 'sentence', text: `rice ${bodyMarker}` };

/** `expected` is the answer while the provider keys are dummies. */
const requests = [
  { name: 'connection check', method: 'GET', path: '/v1/check', expected: 'enrolled' },
  { name: 'coaching, provider rejects the key', path: '/v1/coaching', body: coaching, expected: 'upstream' },
  { name: 'recognition, provider rejects the key', path: '/v1/recognition', body: sentence, expected: 'upstream' },
  { name: 'coaching with a field that is not allowed', path: '/v1/coaching', body: { ...coaching, extra: bodyMarker }, expected: 'invalidRequest' },
  { name: 'body changed after signing', path: '/v1/coaching', body: coaching, tamper: true, expected: 'unauthorized' },
  { name: 'wrong signature', path: '/v1/coaching', body: coaching, sign: () => Buffer.from(headerMarker).toString('base64'), expected: 'unauthorized' },
  { name: 'body over the limit', path: '/v1/coaching', body: { filler: bodyMarker.repeat(3000) }, expected: 'payloadTooLarge' },
];

let unexpected = 0;
for (const { name, method = 'POST', path, body, tamper, sign: signer = sign, expected } of requests) {
  const text = body ? JSON.stringify(body) : '';
  const headers = { 'content-type': 'application/json', 'x-synthetic-marker': headerMarker, ...signedHeaders({ method, path, body: text, sign: signer }) };
  let answer;
  try {
    const response = await fetch(origin + path, { method, headers, ...(method === 'GET' ? {} : { body: tamper ? `${text} ` : text }) });
    const reply = JSON.parse(await response.text());
    answer = reply.error ?? reply.status;
  } catch { answer = 'no readable answer'; }
  if (answer !== expected) unexpected++;
  process.stdout.write(`${answer === expected ? 'ok        ' : 'UNEXPECTED'} ${name}: ${answer}${answer === expected ? '' : ` (expected ${expected})`}\n`);
}

process.stdout.write(`
Now search every log surface for these two markers (worker/README.md, "Synthetic log test"):
  ${bodyMarker}
  ${headerMarker}
This script can't see those surfaces, so its own success is not a pass.
`);
if (unexpected) process.exitCode = 1;
