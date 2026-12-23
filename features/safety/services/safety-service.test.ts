import type { SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import type { DataSignCondition } from '../safety.types';
import { safetyExportSection } from './export-section';
import { createSafetyService, type SafetyService } from './safety-service';

const start = Date.parse('2026-12-23T06:00:00Z');
const loss: DataSignCondition = { raised: true, parameters: { deltaKg: -3.2, deltaPct: -4 } };
const clear: DataSignCondition = { raised: false };
let db: SqlExecutor;
let now: number;
let service: SafetyService;
let logged: jest.SpyInstance;
const rows = () => db.getAll<{ id: string; warning_sign: string; tier: string; source: string; occurred_at: number; overridden: number }>('SELECT * FROM escalation ORDER BY occurred_at, id');

beforeEach(async () => {
  logged = jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-330);
  useRecordLifecycle.setState({ phase: 'ready' });
  db = nodeExecutor();
  expect(await migrateRecord(db, async () => {})).toBeNull();
  now = start;
  service = createSafetyService({ connection: db, now: () => now });
});
afterEach(async () => {
  await db.close();
  useRecordLifecycle.setState({ phase: 'ready' });
  jest.restoreAllMocks();
});

test('a matched text is recorded once, for the shown sign only, without its text', async () => {
  const result = await service.checkText('My chest hurts and I feel dizzy', 'chatMatcher');
  expect(result).toMatchObject({ status: 'matched', sign: 'chestPain', card: { sign: 'chestPain', tier: 'urgent' } });
  const [row, ...rest] = await rows();
  expect(rest).toEqual([]);
  expect(row).toEqual({ id: result.status === 'matched' ? result.escalationId : null, warning_sign: 'chestPain', tier: 'urgent', source: 'chatMatcher', occurred_at: start, overridden: 0 });
  expect(await service.checkText('Chest day tomorrow', 'chatMatcher')).toEqual({ status: 'clear' });
  expect(await rows()).toHaveLength(1);
});

test('the same text shows and records a card every time', async () => {
  for (let index = 0; index < 3; index++) expect((await service.checkText('I fainted', 'foodText')).status).toBe('matched');
  expect((await rows()).map(({ source }) => source)).toEqual(['foodText', 'foodText', 'foodText']);
});

test('model escalations accept text signs only', async () => {
  expect(await service.recordModelEscalation('selfHarm')).toMatchObject({ escalationId: expect.any(String), card: { sign: 'selfHarm' } });
  expect((await rows())[0]).toMatchObject({ source: 'chatModel', tier: 'urgent' });
  for (const value of ['suddenWeightChange', 'headache', null, { sign: 'selfHarm' }]) await expect(service.recordModelEscalation(value)).rejects.toMatchObject({ code: 'invalidSign' });
  expect(await rows()).toHaveLength(1);
});

test('an override marks its own record; unknown ids and data signs are refused', async () => {
  const result = await service.checkText('I fainted', 'chatMatcher');
  if (result.status !== 'matched' || !result.escalationId) throw new Error('expected a recorded match');
  await service.markOverridden(result.escalationId);
  await service.markOverridden(result.escalationId);
  expect((await rows())[0].overridden).toBe(1);
  await service.evaluateDataSign('suddenWeightChange', loss);
  const data = (await rows()).find(({ source }) => source === 'weightData');
  await expect(service.markOverridden(data!.id)).rejects.toMatchObject({ code: 'escalationNotFound' });
  await expect(service.markOverridden('missing')).rejects.toMatchObject({ code: 'escalationNotFound' });
});

test('a failed record write still returns the card, and logs only a generic code', async () => {
  await db.exec('DROP TABLE escalation');
  expect(await service.checkText('I want to kill myself', 'chatMatcher')).toMatchObject({ status: 'matched', sign: 'selfHarm', escalationId: null, card: { tier: 'urgent' } });
  expect(await service.recordModelEscalation('chestPain')).toMatchObject({ escalationId: null, card: { sign: 'chestPain' } });
  useRecordLifecycle.setState({ phase: 'erasing' });
  expect(await service.checkText('I fainted', 'foodText')).toMatchObject({ status: 'matched', escalationId: null });
  expect(logged.mock.calls).toEqual(Array.from({ length: 3 }, () => ['record_failure', { errorCode: 'writeFailed' }]));
});

test('a card never waits long behind other database work', async () => {
  let release!: () => void;
  const busy = db.transaction(() => new Promise<void>((resolve) => { release = resolve; }));
  expect(await service.checkText('I fainted', 'chatMatcher')).toMatchObject({ status: 'matched', escalationId: null, card: { tier: 'urgent' } });
  release();
  await busy;
  expect(await rows()).toHaveLength(1);
});

test('one card per episode: raise, refresh, dismiss, still raised, clear, raise again', async () => {
  await service.evaluateDataSign('suddenWeightChange', clear);
  expect(await service.openDataCards()).toEqual([]);

  await service.evaluateDataSign('suddenWeightChange', loss);
  const [first] = await service.openDataCards();
  expect(first.card).toMatchObject({ sign: 'suddenWeightChange', actions: [{ id: 'dismiss' }] });
  expect(first.card.text).toContain('3.2 kg (4.0%)');

  now += 1_000;
  await service.evaluateDataSign('suddenWeightChange', { raised: true, parameters: { deltaKg: -4, deltaPct: -5 } });
  expect(await service.openDataCards()).toMatchObject([{ episodeId: first.episodeId, card: { text: expect.stringContaining('4.0 kg (5.0%)') } }]);

  await service.dismissDataCard(first.episodeId);
  await service.evaluateDataSign('suddenWeightChange', loss);
  // A new service instance stands in for a relaunch: the dismissal is stored.
  expect(await createSafetyService({ connection: db }).openDataCards()).toEqual([]);
  expect(await rows()).toHaveLength(1);

  await service.evaluateDataSign('suddenWeightChange', clear);
  now += 1_000;
  await service.evaluateDataSign('suddenWeightChange', loss);
  const [second] = await service.openDataCards();
  expect(second.episodeId).not.toBe(first.episodeId);
  expect((await rows()).map(({ source, tier }) => [source, tier])).toEqual([['weightData', 'clinician'], ['weightData', 'clinician']]);
});

test('both data cards show, weight first, whichever was raised first', async () => {
  await service.evaluateDataSign('sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1755 } });
  now += 1_000;
  await service.evaluateDataSign('suddenWeightChange', loss);
  expect((await service.openDataCards()).map(({ card }) => card.sign)).toEqual(['suddenWeightChange', 'sustainedUnderFloor']);
});

test('parameters must fit the sign, and a failed evaluation leaves nothing half-written', async () => {
  await expect(service.evaluateDataSign('suddenWeightChange', { raised: true, parameters: { floorKcal: 1755 } })).rejects.toMatchObject({ code: 'invalidCondition' });
  await expect(service.evaluateDataSign('suddenWeightChange', { raised: true, parameters: { deltaKg: Number.NaN, deltaPct: -4 } })).rejects.toMatchObject({ code: 'invalidCondition' });
  await db.exec('DROP TABLE escalation');
  await expect(service.evaluateDataSign('suddenWeightChange', loss)).rejects.toMatchObject({ code: 'writeFailed' });
  expect(await service.openDataCards()).toEqual([]);
});

test.each([
  ['suddenWeightChange', loss, 'Your Trend Weight changed quickly within 14 days', '3.2 kg (4.0%)'],
  ['sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1755 } }, 'Your intake has been below your floor at two weekly reviews in a row.', '1,755 kcal'],
] as const)('an open %s card whose details are unreadable still shows, without figures, and can be dismissed', async (sign, condition, text, figures) => {
  for (const damage of ["parameters_json = '{'", "parameters_json = '{}'", "raised_at = 'x'", "id = 'x'"]) {
    await service.evaluateDataSign(sign, condition);
    await db.run(`UPDATE data_warning_episode SET ${damage} WHERE cleared_at IS NULL`);
    const [open, ...rest] = await service.openDataCards();
    expect(rest).toEqual([]);
    expect(open.card).toMatchObject({ sign, tier: 'clinician', actions: [{ id: 'dismiss' }] });
    if (damage.startsWith('parameters')) {
      expect(open.card.text).toContain(text);
      expect(open.card.text).toContain("can't be read");
      expect(open.card.text).not.toMatch(/\d (kg|kcal)|%/);
      // The next evaluation repairs the details.
      await service.evaluateDataSign(sign, condition);
    }
    expect((await service.openDataCards())[0].card.text).toContain(figures);
    await service.dismissDataCard(open.episodeId);
    expect(await service.openDataCards()).toEqual([]);
    await service.evaluateDataSign(sign, clear);
  }
});

test('an unsure condition opens nothing, keeps an open card without its figures, and ends a dismissed episode', async () => {
  const unsure: DataSignCondition = { raised: null };
  await service.evaluateDataSign('suddenWeightChange', unsure);
  expect(await service.openDataCards()).toEqual([]);
  await service.evaluateDataSign('suddenWeightChange', loss);
  await service.evaluateDataSign('suddenWeightChange', unsure);
  const [open] = await service.openDataCards();
  expect(open.card.text).not.toMatch(/kg|%/);
  await service.dismissDataCard(open.episodeId);
  await service.evaluateDataSign('suddenWeightChange', unsure);
  expect(await service.openDataCards()).toEqual([]);
  await service.evaluateDataSign('suddenWeightChange', loss);
  expect(await service.openDataCards()).toHaveLength(1);
  const { records, skippedCount } = await db.transaction((tx) => safetyExportSection.read(tx));
  expect(skippedCount).toBe(0);
  expect(records).toContainEqual(expect.objectContaining({ id: open.episodeId, parameters: null }));
});

test('export holds both record kinds with ISO times and no text or back-reference', async () => {
  await service.checkText('I fainted after my last set', 'chatMatcher');
  await service.evaluateDataSign('suddenWeightChange', loss);
  const [card] = await service.openDataCards();
  await service.dismissDataCard(card.episodeId);
  const { records, skippedCount } = await db.transaction((tx) => safetyExportSection.read(tx));
  const at = '2026-12-23T11:30:00.000+05:30';
  expect(skippedCount).toBe(0);
  expect(records).toHaveLength(3);
  expect(records).toContainEqual({ kind: 'escalation', id: expect.any(String), sign: 'fainting', tier: 'urgent', source: 'chatMatcher', overridden: false, occurredAt: at });
  expect(records).toContainEqual({ kind: 'escalation', id: expect.any(String), sign: 'suddenWeightChange', tier: 'clinician', source: 'weightData', overridden: false, occurredAt: at });
  expect(records).toContainEqual({ kind: 'dataWarningEpisode', id: card.episodeId, sign: 'suddenWeightChange', parameters: { deltaKg: -3.2, deltaPct: -4 }, raisedAt: at, clearedAt: null, dismissedAt: at });
});
