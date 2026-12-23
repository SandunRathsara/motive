import { migrations } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { toIsoWithOffset } from '@/lib/utils/time';
import { useLastCoachingContext } from '@/store/last-coaching-context';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { coachVerificationScenarios } from '../verification';
import { createCoachRepository, inCoachTransaction } from './coach-repository';
import { parseSourceTarget } from './coach-sources';
import { coachEraseParticipant } from './erase-participant';
import { coachExportSection } from './export-section';

const initial = useRecordLifecycle.getState();
let db: ReturnType<typeof nodeExecutor>;
beforeEach(async () => {
  db = nodeExecutor();
  await db.exec('PRAGMA foreign_keys = ON');
  await migrateRecord(db, async () => {}, migrations);
});
afterEach(async () => { useRecordLifecycle.setState(initial, true); await db.close(); });
const thread = (id: string, createdAt: number) => ({ id, createdAt, planChangeNumber: null, closedAt: null, closedByEscalation: false });
const question = { kind: 'owner' as const, id: 'q', threadId: 't', text: 'Why?', createdAt: 5, sendState: 'sent' as const };

test('messages keep their order, and the newest thread is the latest', async () => {
  const repository = createCoachRepository(db);
  await repository.insertThread(thread('t', 1));
  await repository.insertThread(thread('newer', 2));
  await repository.appendMessage(question);
  await repository.appendMessage({ kind: 'answer', id: 'a', threadId: 't', text: 'Because.', createdAt: 5, insufficientData: false, citations: [{ kind: 'plan', id: '1', label: 'Plan v1', day: null }] });
  expect((await repository.listMessages('t')).rows.map(({ id, position }) => [id, position])).toEqual([['q', 1], ['a', 2]]);
  expect((await repository.latestThread())?.id).toBe('newer');
  expect((await repository.listSummaries()).rows).toMatchObject([{ id: 'newer', firstQuestion: null }, { id: 't', firstQuestion: 'Why?' }]);
});

test('a failed transaction leaves nothing behind, and writes are refused while the record is locked', async () => {
  await expect(inCoachTransaction(async (repository) => { await repository.insertThread(thread('t', 1)); await repository.appendMessage({ ...question, text: '' }); }, db)).rejects.toMatchObject({ code: 'invalidState' });
  expect((await createCoachRepository(db).listThreads()).rows).toEqual([]);
  useRecordLifecycle.getState().beginErase();
  await expect(inCoachTransaction((repository) => repository.insertThread(thread('t', 1)), db)).rejects.toMatchObject({ code: 'recordWritesBlocked' });
});

test('export contains threads and messages, never the last Coaching Context, and counts unreadable rows', async () => {
  const repository = createCoachRepository(db);
  await repository.insertThread(thread('t', 1));
  await repository.appendMessage(question);
  await db.run("INSERT INTO coach_message (id, thread_id, position, kind, text, created_at, fallback_reason) VALUES ('bad', 't', 2, 'fallback', 'x', 5, 'unheardOf')");
  useLastCoachingContext.getState().hold({ body: 'assembled payload', at: 1 });
  const result = await coachExportSection.read(db);
  expect(result).toEqual({ skippedCount: 1, records: [
    { recordType: 'thread', id: 't', createdAt: toIsoWithOffset(1), planChangeNumber: null, closedAt: null, closedByEscalation: false },
    { recordType: 'message', kind: 'owner', id: 'q', threadId: 't', position: 1, text: 'Why?', createdAt: toIsoWithOffset(5), sendState: 'sent' },
  ] });
  expect(JSON.stringify(result)).not.toContain('assembled payload');
});

test('erasure empties the in-memory Coaching Context', async () => {
  useLastCoachingContext.getState().hold({ body: 'assembled payload', at: 1 });
  expect(await coachEraseParticipant.isClear()).toBe(false);
  await coachEraseParticipant.quiesce();
  await coachEraseParticipant.reset();
  expect(useLastCoachingContext.getState().sent).toBeNull();
  expect(await coachEraseParticipant.isClear()).toBe(true);
});

test.each(coachVerificationScenarios.map((scenario) => [scenario.id, scenario] as const))('scenario %s loads into a real schema', async (_id, scenario) => {
  await db.transaction((tx) => scenario.load(tx, Date.UTC(2026, 11, 10, 12)));
  const { rows, skippedCount } = await createCoachRepository(db).listMessages();
  expect(skippedCount).toBe(0);
  expect(rows).toHaveLength(scenario.id === 'coach-threads' ? 4 : 0);
});

test('source route params are validated', () => {
  expect(parseSourceTarget({ kind: 'plan', id: '2' })).toEqual({ kind: 'plan', id: '2', day: null });
  for (const params of [{}, { kind: 'photo', id: '1' }, { kind: 'day', id: '2026-12-10' }, { kind: 'meal', id: 'm', day: 'yesterday' }, { kind: ['plan'], id: '2' }]) {
    expect(parseSourceTarget(params)).toBeNull();
  }
});
