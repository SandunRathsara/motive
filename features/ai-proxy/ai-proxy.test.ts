import { createElement, type PropsWithChildren } from 'react';
import { Share } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { ProxyError, proxyErrorCodes } from '@/lib/contracts/ai-proxy';
import { ProxyKeyError } from '@/lib/native/proxy-key';
import { queryClient } from '@/lib/query/client';
import { enrolledResult, failedResult, formatFingerprint } from './ai-proxy.view-models';
import { useProxyEnrollment } from './hooks/useProxyEnrollment';
import { aiProxyEraseParticipant } from './services/erase-participant';
import { proxyKey, proxyTransport } from './services/proxy';

jest.mock('./services/proxy', () => ({
  proxyKey: { load: jest.fn(), destroy: jest.fn(), exists: jest.fn() },
  proxyTransport: { check: jest.fn(), cancelAll: jest.fn() },
}));
const key = { publicKey: 'AAAA', fingerprint: 'ab'.repeat(32), software: false };
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client: queryClient }, children);
beforeEach(() => { jest.mocked(proxyKey.load).mockResolvedValue(key); });
afterEach(() => { queryClient.clear(); jest.restoreAllMocks(); jest.clearAllMocks(); });

test('every proxy failure has one of the six statuses', () => {
  const statuses = Object.fromEntries(proxyErrorCodes.map((code) => [code, failedResult(code).label]));
  expect(statuses).toMatchObject({
    unauthorized: 'Not enrolled', clockSkew: 'Clock off', disabled: 'Disabled', capReached: 'Cap reached',
    offline: 'Unreachable', timeout: 'Unreachable', upstream: 'Unreachable', notConfigured: 'Unreachable',
  });
});

test('a corrected clock stays Enrolled and says so', () => {
  expect(enrolledResult(-60_000).detail).not.toContain('clock');
  expect(enrolledResult(-300_000)).toMatchObject({ label: 'Enrolled', detail: expect.stringContaining('5 minutes off') });
  expect(formatFingerprint('0123456789ab')).toBe('0123 4567 89ab');
});

test('shows the fingerprint, shares only the public key and reports the check', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
  jest.mocked(proxyTransport.check).mockRejectedValueOnce(new ProxyError('unauthorized')).mockResolvedValueOnce({ clockOffMs: 0 });
  const { result } = await renderHook(() => useProxyEnrollment(), { wrapper });
  await waitFor(() => expect(result.current.key).toEqual({ state: 'ready', fingerprint: Array(16).fill('abab').join(' '), software: false }));
  expect(result.current.connection).toEqual({ state: 'idle' });
  await act(() => result.current.share());
  expect(share).toHaveBeenCalledWith({ message: 'AAAA' });
  await act(() => result.current.check());
  await waitFor(() => expect(result.current.connection).toMatchObject({ state: 'done', status: 'notEnrolled' }));
  await act(() => result.current.check());
  await waitFor(() => expect(result.current.connection).toMatchObject({ state: 'done', status: 'enrolled' }));
  share.mockRejectedValue(new Error('no sheet'));
  await act(() => result.current.share());
  expect(result.current.shareErrorText).toBe('Couldn’t open the share sheet. Try again.');
});

test('a device without a Secure Enclave gets a plain reason and cannot check', async () => {
  jest.mocked(proxyKey.load).mockRejectedValue(new ProxyKeyError('unavailable'));
  const { result } = await renderHook(() => useProxyEnrollment(), { wrapper });
  await waitFor(() => expect(result.current.key).toMatchObject({ state: 'failed', text: expect.stringContaining('Secure Enclave') }));
  await act(() => result.current.check());
  expect(proxyTransport.check).not.toHaveBeenCalled();
});

test('delete-all cancels requests, destroys the key and is clear only once it is gone', async () => {
  await aiProxyEraseParticipant.quiesce();
  expect(proxyTransport.cancelAll).toHaveBeenCalledTimes(1);
  await aiProxyEraseParticipant.reset();
  expect(proxyKey.destroy).toHaveBeenCalledTimes(1);
  jest.mocked(proxyKey.exists).mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(new ProxyKeyError('keychain'));
  expect(await aiProxyEraseParticipant.isClear()).toBe(false);
  expect(await aiProxyEraseParticipant.isClear()).toBe(true);
  await expect(aiProxyEraseParticipant.isClear()).rejects.toMatchObject({ code: 'keychain' });
});
