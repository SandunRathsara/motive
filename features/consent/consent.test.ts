import { createElement, type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { queryClient } from '@/lib/query/client';
import { toIsoWithOffset } from '@/lib/utils/time';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { termsFor, type ConsentTerms } from './consent.terms';
import { consentStatusFor } from './consent.utils';
import { useConsent } from './hooks/useConsent';
import { createConsentService } from './services/consent-service';
import { consentExportSection } from './services/export-section';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));
let db: SqlExecutor;
beforeEach(async () => {
  db = nodeExecutor();
  await migrateRecord(db, async () => {});
  jest.mocked(requireRecord).mockReturnValue(db);
  useRecordLifecycle.setState({ phase: 'ready' });
  jest.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(async () => { queryClient.clear(); await db.close(); jest.restoreAllMocks(); });
const rows = () => db.getAll<{ revoked_at: number | null }>('SELECT * FROM consent ORDER BY id');

test.each([
  [null, 'notAsked'],
  [{ provider: 'A', termsVersion: '1', revokedAt: null }, 'granted'],
  [{ provider: 'A', termsVersion: '1', revokedAt: 5 }, 'revoked'],
  [{ provider: 'B', termsVersion: '1', revokedAt: null }, 'termsChanged'],
  [{ provider: 'A', termsVersion: '0', revokedAt: null }, 'termsChanged'],
] as const)('latest row %j is %s', (latest, status) => {
  expect(consentStatusFor(latest, { provider: 'A', termsVersion: '1' })).toBe(status);
});

test('terms name the provider, and the version covers provider, retention and data categories', () => {
  const terms = termsFor('aiCoach', 'Anthropic');
  expect(terms).toMatchObject({ provider: 'Anthropic', termsVersion: 'Anthropic/retention-2026-12-23/data-3' });
  expect(terms.retention).toContain('Data already sent to Anthropic');
  expect(termsFor('aiCoach', null)).toMatchObject({ provider: null, termsVersion: 'none/retention-0/data-3' });
});

test('the consent copy names what the requests carry beyond the obvious (AI-1)', () => {
  const coach = termsFor('aiCoach', 'Anthropic').dataSent;
  for (const sent of ['Goal and its rate', 'exercise and session names', 'estimated energy expenditure', 'last weekly review', 'the plan change']) expect(coach).toContain(sent);
  expect(termsFor('foodRecognition', 'Anthropic').dataSent).toContain('its name, preparation and portion');
});

test('grant, revoke and re-grant keep every row, per kind, and announce only real changes', async () => {
  let time = 1_000;
  // A clock moved backwards must not block a revoke.
  const service = createConsentService((kind) => termsFor(kind, 'Anthropic'), () => time);
  const heard: string[] = [];
  service.onChanged(() => { throw new Error('broken listener'); });
  const stop = service.onChanged((kind, status) => heard.push(`${kind}:${status}`));
  await service.revoke('aiCoach');
  await service.grant('aiCoach');
  await service.grant('aiCoach');
  expect(await service.status('aiCoach')).toBe('granted');
  expect(await service.status('foodRecognition')).toBe('notAsked');
  time = 10;
  await service.revoke('aiCoach');
  await service.revoke('aiCoach');
  expect(await service.status('aiCoach')).toBe('revoked');
  stop();
  await service.grant('aiCoach');
  expect(heard).toEqual(['aiCoach:granted', 'aiCoach:revoked']);
  expect((await rows()).map((row) => row.revoked_at)).toEqual([null, 10, null]);
});

test('changed terms ask again, and an old grant can still be revoked', async () => {
  const old = createConsentService((kind) => ({ ...termsFor(kind, 'Anthropic'), termsVersion: 'old' }));
  await old.grant('foodRecognition');
  const current = createConsentService((kind) => termsFor(kind, 'Anthropic'));
  expect(await current.status('foodRecognition')).toBe('termsChanged');
  await current.revoke('foodRecognition');
  expect(await current.status('foodRecognition')).toBe('revoked');
  await current.grant('foodRecognition');
  expect(await current.status('foodRecognition')).toBe('granted');
});

test('nothing can be granted without a provider, during an erase, or unread', async () => {
  const none = (kind: 'foodRecognition' | 'aiCoach'): ConsentTerms => termsFor(kind, null);
  await expect(createConsentService(none).grant('aiCoach')).rejects.toMatchObject({ code: 'notConfigured' });
  useRecordLifecycle.setState({ phase: 'erasing' });
  await expect(createConsentService().grant('aiCoach')).rejects.toMatchObject({ code: 'recordWritesBlocked' });
  expect(await rows()).toEqual([]);
  jest.mocked(requireRecord).mockImplementation(() => { throw new Error('closed'); });
  await expect(createConsentService().status('aiCoach')).rejects.toMatchObject({ code: 'readFailed' });
});

test('the table refuses edits and deletes', async () => {
  await createConsentService().grant('aiCoach');
  await expect(db.run('UPDATE consent SET revoked_at = 1')).rejects.toThrow('append-only');
  await expect(db.run('DELETE FROM consent')).rejects.toThrow('append-only');
  await expect(db.run("INSERT INTO consent (kind, provider, terms_version, granted_at) VALUES ('other', 'A', '1', 1)")).rejects.toThrow();
});

test('the export holds the full history with ISO times', async () => {
  let time = 1_700_000_000_000;
  const service = createConsentService((kind) => termsFor(kind, 'Anthropic'), () => time);
  await service.grant('aiCoach');
  time += 1_000;
  await service.revoke('aiCoach');
  const grantedAt = toIsoWithOffset(1_700_000_000_000);
  const shared = { kind: 'aiCoach', provider: 'Anthropic', termsVersion: termsFor('aiCoach', 'Anthropic').termsVersion, grantedAt };
  expect(await consentExportSection.read(db)).toEqual({ skippedCount: 0, records: [
    { id: 1, ...shared, revokedAt: null }, { id: 2, ...shared, revokedAt: toIsoWithOffset(1_700_000_001_000) },
  ] });
});

const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client: queryClient }, children);
test('useConsent follows a grant and a revoke, and a failed write stays off with a reason', async () => {
  const { result } = await renderHook(() => useConsent('aiCoach'), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('notAsked'));
  await act(async () => { expect(await result.current.grant()).toBe(true); });
  await waitFor(() => expect(result.current.status).toBe('granted'));
  await act(async () => { expect(await result.current.revoke()).toBe(true); });
  await waitFor(() => expect(result.current.status).toBe('revoked'));
  useRecordLifecycle.setState({ phase: 'erasing' });
  await act(async () => { expect(await result.current.grant()).toBe(false); });
  expect(result.current).toMatchObject({ status: 'revoked', busy: false, errorText: 'Your record is busy, so your choice wasn’t saved. Try again.' });
});
