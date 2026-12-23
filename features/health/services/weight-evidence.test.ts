import type { SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { createHealthRepository } from './health-repository';
import { getWeightEvidenceIn } from './weight-evidence';

let db: SqlExecutor;
beforeEach(async () => { db = nodeExecutor(); await migrateRecord(db, async () => {}); useRecordLifecycle.setState({ phase: 'ready' }); });
afterEach(async () => { await db.close(); });

const sample = (index: number, date: number, hour: number, value: number) => {
  const startMs = Date.UTC(2026, 10, date, hour);
  return {
    uuid: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, type: 'bodyMass', value, unit: 'kg', startMs, endMs: startMs,
    source: { bundleId: 'scale', name: 'Scale' }, sourceRevision: {}, device: null, userEntered: false,
  } as const;
};

test('inside a transaction it gives the earliest weight per day and both Trend Weights, and nothing for missing days', async () => {
  await createHealthRepository(db).upsertSamples([sample(1, 1, 7, 81), sample(2, 1, 20, 83), sample(3, 3, 7, 79)]);
  const read = (date: number) => db.transaction((tx) => getWeightEvidenceIn(tx, { startDay: '2026-11-01', endDay: '2026-11-03' }, { now: Date.UTC(2026, 10, date, 12), utcOffsetMinutes: () => 0 }));
  const fresh = await read(3);
  expect(fresh.days.map((day) => day.known ? day.value : null)).toEqual([81, null, 79]);
  expect(fresh.trendWeight).toMatchObject({ known: true, value: 80 });
  const stale = await read(20);
  expect(stale.trendWeight.known).toBe(false);
  expect(stale.latestKnownTrendWeight).toMatchObject({ known: true, value: 79 });
});
