import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { Provider, RecognitionRequest } from '../contract';
import type { CallResult, HarnessClient } from '../signing/client';
import { item, meal, mealSet, noRulings, recognized, usage } from '../testing';
import { planCaptures, runBenchmark } from './benchmark';
import { Ledger, worstCaseUsd } from './ledger';
import { pinInputs, RunLog } from './log';

const root = mkdtempSync(path.join(tmpdir(), 'motive-run-'));
after(() => rmSync(root, { recursive: true }));
let files = 0;
const file = () => path.join(root, `${files += 1}.jsonl`);

test('the ledger stops before the budget and survives a crash mid-call', () => {
  const target = file();
  const ledger = new Ledger(target, 1);
  ledger.settle(ledger.reserve(0.25), 0.02);
  ledger.reserve(0.25);
  appendFileSync(target, '{"type":"settle","id":2,"us');
  const reopened = new Ledger(target, 1);
  assert.equal(reopened.spentUsd.toFixed(2), '0.27');
  reopened.reserve(0.7);
  assert.throws(() => reopened.reserve(0.05), /Budget stop/);
  assert.equal(new Ledger(target, 1).spentUsd.toFixed(2), '0.97');
  for (const budget of [25, 0, Number.NaN]) assert.throws(() => new Ledger(target, budget), /below \$25/);
});

test('a run directory refuses changed inputs', () => {
  pinInputs(root, { worker: 'https://dev.example.com', mealSet: 'a' });
  pinInputs(root, { fixtures: 'f' });
  pinInputs(root, { mealSet: 'a', fixtures: 'f' });
  assert.throws(() => pinInputs(root, { mealSet: 'b' }), /mealSet changed/);
});

const meals = mealSet([meal({ repeat: true }), meal({ id: 'm2' })]);
const photos = new Map([['m1', Buffer.from('one')], ['m2', Buffer.from('two')]]);
type Answer = (body: RecognitionRequest, provider: Provider, count: number) => CallResult;
const success: Answer = (_, provider) => ({ ok: true, json: recognizedJson, usage: usage(provider), latencyMs: 10 });
const outcome = recognized(item('White rice', 200));
const recognizedJson = outcome.ok ? outcome.response : null;

function fakeClient(answer: Answer) {
  const sent: { body: RecognitionRequest; provider: Provider }[] = [];
  const client: HarnessClient = {
    check: async () => {},
    call: async (_path, body, provider) => {
      const parsed: RecognitionRequest = JSON.parse(body);
      sent.push({ body: parsed, provider });
      return answer(parsed, provider, sent.length);
    },
  };
  return { client, sent };
}
const run = (client: HarnessClient, log: RunLog, ledger = new Ledger(file())) =>
  runBenchmark({ mealSet: meals, photos, adjudications: noRulings, client, ledger, log, progress: () => {} });

test('plans every input for both providers, and repeats only the marked meals', () => {
  const plan = planCaptures(meals);
  assert.equal(plan.length, 2 * 2 * 2 + 2 * 2 * 2);
  assert.deepEqual(plan.slice(0, 2).map((each) => each.provider), ['openai', 'anthropic']);
  assert.ok(plan.filter((each) => each.run > 1).every((each) => each.meal.id === 'm1'));
});

test('sends one correction per first run, resumes without repeating a call, and logs no request', async () => {
  const target = file();
  const first = fakeClient((body, provider, count) => count === 6 ? { ok: false, error: 'capReached', answered: true, usage: null, latencyMs: 1 } : success(body, provider, count));
  await assert.rejects(run(first.client, new RunLog(target)), /capReached/);
  const second = fakeClient(success);
  assert.equal(await run(second.client, new RunLog(target)), 0);
  const sent = [...first.sent.slice(0, 5), ...second.sent];
  assert.equal(sent.length, 16 + 8);
  const corrections = sent.filter(({ body }) => body.mode === 'clarification');
  assert.equal(corrections.length, 8);
  assert.ok(corrections.every(({ body }) => body.mode === 'clarification' && body.text === 'It was 200 g of rice' && body.item.name === 'White rice'));
  assert.ok(sent.every(({ body }) => body.mode !== 'photo' || body.caption === undefined));
  const written = readFileSync(target, 'utf8');
  for (const secret of ['imageBase64', 'signature', 'A bowl of rice']) assert.ok(!written.includes(secret), secret);
  const third = fakeClient(success);
  await run(third.client, new RunLog(target));
  assert.equal(third.sent.length, 0);
});

test('scores provider failures, but leaves an outage pending', async () => {
  const log = new RunLog(file());
  const ledger = new Ledger(file());
  const { client } = fakeClient((body, provider, count) => count === 1 ? { ok: false, error: 'timeout', answered: false, usage: null, latencyMs: 45_000 }
    : count === 2 ? { ok: false, error: 'fdcUnavailable', answered: true, usage: usage(provider), latencyMs: 10 } : success(body, provider, count));
  assert.equal(await run(client, log, ledger), 1);
  const timedOut = log.get('recognition/openai/m1/photo/1');
  assert.ok(timedOut?.type === 'recognition');
  assert.deepEqual(timedOut.outcome, { ok: false, error: 'timeout' });
  assert.equal(log.get('recognition/anthropic/m1/photo/1'), undefined);
  assert.ok(ledger.spentUsd > worstCaseUsd.recognition, 'an unmeasured timeout keeps its full reservation');
});

test('a provider that never answers stops the run without using up the budget', async () => {
  const log = new RunLog(file());
  const ledger = new Ledger(file());
  const { client } = fakeClient((body, provider, count) => provider === 'anthropic' ? { ok: false, error: 'upstream', answered: true, usage: null, latencyMs: 5 } : success(body, provider, count));
  await assert.rejects(run(client, log, ledger), /3 "upstream" failures in a row for anthropic/);
  assert.ok(ledger.spentUsd < worstCaseUsd.recognition, 'an unbilled error costs nothing');
  assert.ok(log.entries.every((entry) => entry.type === 'outage' || entry.provider === 'openai'));
});

test('resends a correction that a ruling shows went to the wrong item', async () => {
  const target = file();
  const two = recognized(item('Basmati', 200, { grounding: { kind: 'unmatched' } }), item('Raita', 100, { grounding: { kind: 'unmatched' }, portion: { text: '1 cup', amount: 220, unit: 'g', grams: 220 } }));
  const answer: Answer = (_, provider) => ({ ok: true, json: two.ok ? two.response : null, usage: usage(provider), latencyMs: 10 });
  await run(fakeClient(answer).client, new RunLog(target));
  const again = fakeClient(answer);
  const rulings = ['m1', 'm2'].map((id) => ({ meal: id, recognized: 'basmati', itemId: 'rice' }));
  await runBenchmark({ mealSet: meals, photos, adjudications: { version: 1, rulings }, client: again.client, ledger: new Ledger(file()), log: new RunLog(target), progress: () => {} });
  assert.equal(again.sent.length, 8);
  assert.ok(again.sent.every(({ body }) => body.mode === 'clarification' && body.item.name === 'Basmati'));
});

test('stops when the Worker cannot prove the provider or the model', async () => {
  const stops = (answer: Answer, message: RegExp) => assert.rejects(run(fakeClient(answer).client, new RunLog(file())), message);
  await stops((body, provider, count) => ({ ...success(body, provider, count), usage: null }), /x-motive-usage/);
  await stops((body, provider, count) => ({ ...success(body, provider, count), usage: usage('openai') }), /Worker used openai/);
  await stops((body, provider, count) => ({ ...success(body, provider, count), usage: { ...usage(provider), model: `m${count}` } }), /changed model/);
});

test('stops when the prompts or the model change, in one run or before a resume', async () => {
  const changed = (change: object, from: number): Answer => (body, provider, count) => {
    const result = success(body, provider, count);
    return count < from ? result : { ...result, usage: { ...usage(provider), ...change } };
  };
  await assert.rejects(run(fakeClient(changed({ promptHash: 'prompts-2' }, 3)).client, new RunLog(file())), /prompts or schemas/);
  for (const [change, message] of [[{ promptHash: 'prompts-2' }, /prompts or schemas/], [{ model: 'other' }, /changed model/]] as const) {
    const target = file();
    const capped = fakeClient((body, provider, count) => count === 6 ? { ok: false, error: 'capReached', answered: true, usage: null, latencyMs: 1 } : success(body, provider, count));
    await assert.rejects(run(capped.client, new RunLog(target)), /capReached/);
    const resumed = fakeClient(changed(change, 1));
    await assert.rejects(run(resumed.client, new RunLog(target)), message);
    assert.equal(resumed.sent.length, 1);
  }
});
