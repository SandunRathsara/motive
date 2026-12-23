import { textWarningSignIds } from '@/lib/contracts/warning-signs';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { migrateRecord } from '@/lib/persistence/runner';
import { safetyFixtures } from '../safety.fixtures';
import { safetyScenarios } from '../verification';
import { createSafetyService } from './safety-service';
import { runSafetyFixtures, safetyGalleryItems } from './verification-tools';

test('the runner passes with the shipped region and fails without one', () => {
  expect(runSafetyFixtures()).toMatchObject({ passed: true, failures: [], regionProblems: [], fixtureSummary: `${safetyFixtures.length} of ${safetyFixtures.length} fixtures passed (set 3)` });
  expect(runSafetyFixtures(null)).toMatchObject({ passed: false, failures: [], regionProblems: ['Region not set'], regionSummary: null });
});

test('the gallery shows every text sign in both variants, every data sign and the no-region wording', () => {
  const items = safetyGalleryItems();
  expect(new Set(items.map(({ key }) => key)).size).toBe(items.length);
  for (const sign of textWarningSignIds) expect(items.filter(({ card, key }) => card.sign === sign && !key.endsWith('no-region'))).toHaveLength(2);
  expect(items.filter(({ card }) => card.sign === 'suddenWeightChange')).toHaveLength(3);
  expect(items.filter(({ card }) => card.sign === 'sustainedUnderFloor')).toHaveLength(2);
  expect(items.filter(({ key }) => key.endsWith('no-region')).every(({ card }) => card.actions.every(({ id }) => !id.startsWith('call')))).toBe(true);
});

test('every scenario loads in one transaction; the two-card scenario shows weight first', async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  for (const scenario of safetyScenarios) {
    const db = nodeExecutor();
    try {
      await migrateRecord(db, async () => {});
      await db.transaction((tx) => scenario.load(tx, Date.parse('2026-12-23T06:00:00Z')));
      const cards = await createSafetyService({ connection: db }).openDataCards();
      expect(cards.map(({ card }) => card.sign)).toEqual(scenario.id === 'safety-two-cards' ? ['suddenWeightChange', 'sustainedUnderFloor'] : []);
    } finally { await db.close(); }
  }
});
