import { createHmac } from 'node:crypto';
import { fail, signedHeaders, workerOrigin } from './signing.mjs';

// The admin key comes from the environment, so it never appears in the process list or the shell history.
const key = process.env.MOTIVE_ADMIN_KEY ?? '';
const [url, action] = process.argv.slice(2);
const origin = workerOrigin(url);
if (!origin || !['status', 'disable', 'enable'].includes(action)) fail('Usage: MOTIVE_ADMIN_KEY=… npm run admin -- https://<worker host> status|disable|enable');
if (key.length < 32) fail('Set MOTIVE_ADMIN_KEY to the ADMIN_KEY secret of that Worker (32 characters or more).');

const path = '/v1/admin';
const body = JSON.stringify({ action });
const sign = (text) => createHmac('sha256', key).update(text).digest('base64');
try {
  const response = await fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', ...signedHeaders({ method: 'POST', path, body, sign }) }, body });
  process.stdout.write(`${response.status} ${await response.text()}\n`);
  if (!response.ok) process.exitCode = 1;
} catch {
  fail('The Worker could not be reached.');
}
