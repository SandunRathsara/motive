import { createElement, type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { consentStatus, type ConsentStatus } from '@/features/consent';
import { FoodError } from '../food.errors';
import { foodDraft, foodItem } from '../food.test-kit';
import type { ItemRunState } from '../services/item-runs';
import { foodQueue, foodService, itemRuns } from '../services/food';
import { photos } from '../services/photos';
import { useFoodCapture } from './useFoodCapture';
import { useFoodQueue } from './useFoodQueue';
import { useFoodReview } from './useFoodReview';

let mockConsentListener: ((kind: string, status: ConsentStatus) => void) | null = null;
jest.mock('@/features/consent', () => ({
  consentStatus: jest.fn(),
  onConsentChanged: (listener: (kind: string, status: ConsentStatus) => void) => { mockConsentListener = listener; return () => { mockConsentListener = null; }; },
}));
jest.mock('@/features/safety', () => ({ escalationCard: jest.fn() }));
jest.mock('@/lib/native/connectivity', () => ({ isOnline: async () => true, subscribeOnline: () => () => {}, useOnline: () => true }));
jest.mock('../services/photos', () => ({ photos: { takePhoto: jest.fn(), choosePhoto: jest.fn(), uri: jest.fn(async () => 'file:///photos/d1.jpg') } }));
const mockRuns: ReadonlyMap<string, ItemRunState> = new Map();
jest.mock('../services/food', () => ({
  foodService: {
    capturePhoto: jest.fn(), captureSentence: jest.fn(), submitPhoto: jest.fn(), isFirstAwaitingConsent: jest.fn(), discard: jest.fn(),
    readReview: jest.fn(), leaveReview: jest.fn(), confirm: jest.fn(), checkSentence: jest.fn(), addRequest: jest.fn(), commitAddition: jest.fn(),
    setMealTime: jest.fn(), recover: jest.fn(),
  },
  foodQueue: { start: jest.fn(), stop: jest.fn(), setForeground: jest.fn(), setOnline: jest.fn(), consentChanged: jest.fn() },
  itemRuns: { run: jest.fn(), abortAll: jest.fn(), subscribe: () => () => {}, snapshot: () => mockRuns },
  recognitionConsentGranted: async () => true,
}));
const service = jest.mocked(foodService);
const queue = jest.mocked(foodQueue);
const runs = jest.mocked(itemRuns);
const consent = jest.mocked(consentStatus);

let client: QueryClient;
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
beforeEach(() => {
  for (const fn of [...Object.values(service), ...Object.values(queue), runs.run, runs.abortAll]) fn.mockReset();
  service.leaveReview.mockResolvedValue(undefined);
  service.recover.mockResolvedValue(undefined);
  runs.abortAll.mockResolvedValue(undefined);
  consent.mockReset().mockResolvedValue('granted');
  jest.mocked(photos.choosePhoto).mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: Infinity }, mutations: { retry: false, networkMode: 'always', gcTime: Infinity } } });
});
afterEach(() => { client.clear(); });

describe('useFoodCapture', () => {
  const setup = async () => {
    const h = { onSent: jest.fn(), onDiscarded: jest.fn() };
    return { ...h, ...await renderHook(() => useFoodCapture(h), { wrapper }) };
  };

  test('a sentence is saved, then consent is asked only for the first draft that needs it', async () => {
    consent.mockResolvedValue('notAsked');
    service.captureSentence.mockResolvedValue(foodDraft());
    service.isFirstAwaitingConsent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { result, onSent } = await setup();
    await act(async () => { result.current.actions.startDescribe(); });
    expect(result.current.model.step).toBe('describe');
    await act(async () => { result.current.actions.submit('rice'); });
    expect(service.captureSentence).toHaveBeenCalledWith(expect.objectContaining({ text: 'rice', consent: false }));
    await waitFor(() => expect(onSent).toHaveBeenLastCalledWith('d1', true));
    await act(async () => { result.current.actions.submit('dal'); });
    await waitFor(() => expect(onSent).toHaveBeenLastCalledWith('d1', false));
  });

  test('changed terms are asked about once, even with other drafts waiting', async () => {
    consent.mockResolvedValue('termsChanged');
    service.captureSentence.mockResolvedValue(foodDraft());
    const { result, onSent } = await setup();
    await act(async () => { result.current.actions.submit('rice'); });
    await waitFor(() => expect(onSent).toHaveBeenLastCalledWith('d1', true));
    await act(async () => { result.current.actions.submit('dal'); });
    await waitFor(() => expect(onSent).toHaveBeenLastCalledWith('d1', false));
    expect(service.isFirstAwaitingConsent).not.toHaveBeenCalled();
  });

  test('a declined consent is not asked again', async () => {
    consent.mockResolvedValue('revoked');
    service.captureSentence.mockResolvedValue(foodDraft());
    const { result, onSent } = await setup();
    await act(async () => { result.current.actions.submit('rice'); });
    await waitFor(() => expect(onSent).toHaveBeenCalledWith('d1', false));
  });

  test('a failed save keeps the owner on the screen with a plain error', async () => {
    service.captureSentence.mockRejectedValue(new FoodError('writeFailed'));
    const { result, onSent } = await setup();
    await act(async () => { result.current.actions.submit('rice'); });
    await waitFor(() => expect(result.current.model.errorText).toBe('Not saved. Nothing was changed. Try again.'));
    expect(onSent).not.toHaveBeenCalled();
  });

  test('a picked photo is saved at once; leaving without Send still sends it, exactly once', async () => {
    jest.mocked(photos.choosePhoto).mockResolvedValue({ uri: 'file:///cache/a.jpg', width: 1, height: 1, takenAt: null });
    service.capturePhoto.mockResolvedValue(foodDraft({ captureType: 'photo', photoRef: 'd1.jpg', state: 'captured' }));
    const { result, unmount, rerender } = await setup();
    await act(async () => { result.current.actions.choosePhoto(); });
    await waitFor(() => expect(result.current.model).toMatchObject({ step: 'caption', photoUri: 'file:///photos/d1.jpg' }));
    await rerender({});
    expect(service.submitPhoto).not.toHaveBeenCalled();
    await unmount();
    await waitFor(() => expect(service.submitPhoto).toHaveBeenCalledTimes(1));
    expect(service.submitPhoto).toHaveBeenCalledWith('d1', expect.objectContaining({ caption: '', consent: true }));
  });

  test('a photo still being saved when the screen closes is sent once it is saved', async () => {
    jest.mocked(photos.choosePhoto).mockResolvedValue({ uri: 'file:///cache/a.jpg', width: 1, height: 1, takenAt: null });
    let save: (draft: ReturnType<typeof foodDraft>) => void = () => undefined;
    service.capturePhoto.mockReturnValue(new Promise((resolve) => { save = resolve; }));
    const { result, unmount } = await setup();
    await act(async () => { result.current.actions.choosePhoto(); });
    await unmount();
    expect(service.submitPhoto).not.toHaveBeenCalled();
    await act(async () => { save(foodDraft({ captureType: 'photo', photoRef: 'd1.jpg', state: 'captured' })); });
    await waitFor(() => expect(service.submitPhoto).toHaveBeenCalledTimes(1));
  });

  test('a sentence still being saved when the screen closes opens nothing', async () => {
    let save: (draft: ReturnType<typeof foodDraft>) => void = () => undefined;
    service.captureSentence.mockReturnValue(new Promise((resolve) => { save = resolve; }));
    const { result, unmount, onSent } = await setup();
    await act(async () => { result.current.actions.submit('rice'); });
    await waitFor(() => expect(service.captureSentence).toHaveBeenCalledTimes(1));
    await unmount();
    await act(async () => { save(foodDraft()); });
    expect(onSent).not.toHaveBeenCalled();
  });

  test('a cancelled picker leaves nothing behind', async () => {
    jest.mocked(photos.choosePhoto).mockResolvedValue(null);
    const { result } = await setup();
    await act(async () => { result.current.actions.choosePhoto(); });
    expect(service.capturePhoto).not.toHaveBeenCalled();
    expect(result.current.model.step).toBe('choose');
  });
});

describe('useFoodReview', () => {
  const setup = async () => {
    service.readReview.mockResolvedValue({ kind: 'draft', photoUri: null, draft: foodDraft(), items: [foodItem()], fragments: [], skippedCount: 0 });
    const rendered = await renderHook(() => useFoodReview('draft', 'd1'), { wrapper });
    await waitFor(() => expect(rendered.result.current.model.status).toBe('ready'));
    return rendered;
  };

  test('Confirm reports the active time and resolves only after the commit', async () => {
    service.confirm.mockResolvedValue('e1');
    const { result } = await setup();
    let confirmed = false;
    await act(async () => { confirmed = await result.current.confirm(); });
    expect(confirmed).toBe(true);
    expect(service.confirm).toHaveBeenCalledWith('d1', expect.any(Number));
  });

  test('a failed Confirm keeps the review open with its error', async () => {
    service.confirm.mockRejectedValue(new FoodError('noItems'));
    const { result } = await setup();
    let confirmed = true;
    await act(async () => { confirmed = await result.current.confirm(); });
    expect(confirmed).toBe(false);
    await waitFor(() => expect(result.current.errorText).toBe('Add an item before you confirm.'));
    expect(result.current.model.status).toBe('ready');
  });

  test('a sentence passes the on-device check before it is sent; a failed check sends nothing', async () => {
    service.addRequest.mockReturnValue({ mode: 'addItem', text: 'milk' });
    runs.run.mockImplementation(async () => { expect(service.checkSentence).toHaveBeenCalledWith({ kind: 'draft', id: 'd1' }, 'milk'); return true; });
    const { result } = await setup();
    let added = false;
    await act(async () => { added = await result.current.actions.addItem('milk'); });
    expect(added).toBe(true);
    expect(runs.run).toHaveBeenCalledWith(expect.objectContaining({ key: 'add:d1', ownerId: 'd1', request: { mode: 'addItem', text: 'milk' } }));
    service.checkSentence.mockRejectedValue(new Error('unavailable'));
    await act(async () => { added = await result.current.actions.addItem('tea'); });
    expect(added).toBe(false);
    expect(runs.run).toHaveBeenCalledTimes(1);
  });

  test('a time that is not a time is refused with a reason', async () => {
    const { result } = await setup();
    let set = true;
    await act(async () => { set = await result.current.actions.setTime('25:00'); });
    expect(set).toBe(false);
    expect(service.setMealTime).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.errorText).toContain('Enter a time like 13:05'));
  });

  test('leaving keeps the review time on the draft', async () => {
    const { unmount } = await setup();
    await unmount();
    expect(service.leaveReview).toHaveBeenCalledWith('d1', expect.any(Number));
  });
});

describe('useFoodQueue', () => {
  test('recovers, then runs; revoking aborts every send, and disabling stops the queue', async () => {
    const { rerender, unmount } = await renderHook(({ enabled }: { enabled: boolean }) => useFoodQueue(enabled), { initialProps: { enabled: false } });
    expect(service.recover).not.toHaveBeenCalled();
    await rerender({ enabled: true });
    await waitFor(() => expect(queue.start).toHaveBeenCalledTimes(1));
    await act(async () => { mockConsentListener?.('aiCoach', 'revoked'); });
    expect(queue.consentChanged).not.toHaveBeenCalled();
    await act(async () => { mockConsentListener?.('foodRecognition', 'revoked'); });
    expect(runs.abortAll).toHaveBeenCalledTimes(1);
    expect(queue.consentChanged).toHaveBeenCalledWith(false);
    await rerender({ enabled: false });
    expect(queue.stop).toHaveBeenCalledTimes(1);
    await unmount();
  });
});
