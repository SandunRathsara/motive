import { useEffect, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { consentStatus, onConsentChanged } from '@/features/consent';
import { escalationCard } from '@/features/safety';
import { useOnline } from '@/lib/native/connectivity';
import { FoodError } from '../food.errors';
import { shiftCalendarDay, withClockTime } from '../food.format';
import type { FoodOwner } from '../food.schemas';
import type { FoodReviewActions, FoodReviewViewModel } from '../food.types';
import { addRunKey, foodErrorText, reviewContent } from '../food.view-models';
import { foodService, itemRuns } from '../services/food';
import type { ItemRunInput } from '../services/item-runs';
import { foodKeys } from './query-keys';
import { useActiveTimer } from './useActiveTimer';
import { useNow } from './useNow';

/** Only labels the sentence fields; the queue and `itemRuns` check consent themselves before every send. */
function useRecognitionConsent(): boolean {
  const { data, refetch } = useQuery({
    queryKey: [...foodKeys.all, 'consent'],
    queryFn: async () => { try { return await consentStatus('foodRecognition') === 'granted'; } catch { return false; } },
  });
  useEffect(() => onConsentChanged(() => { void refetch(); }), [refetch]);
  return data ?? false;
}

/** S9 for a draft or a confirmed entry (FOOD-3 to FOOD-9). Every edit commits on its own; Confirm moves the draft. */
export function useFoodReview(kind: FoodOwner['kind'], id: string) {
  const owner: FoodOwner = { kind, id };
  const online = useOnline();
  const consent = useRecognitionConsent();
  const now = useNow();
  const runs = useSyncExternalStore(itemRuns.subscribe, itemRuns.snapshot, itemRuns.snapshot);
  // Once the meal is confirmed, discarded or deleted, the screen keeps its last content while it closes.
  const [closing, setClosing] = useState(false);
  const query = useQuery({ queryKey: foodKeys.review(owner), queryFn: () => foodService.readReview(owner), enabled: !closing });
  const { data } = query;
  const edit = useMutation({ mutationKey: ['food', 'edit'], mutationFn: (work: () => Promise<unknown>) => work() });
  const leave = useMutation({ mutationKey: ['food', 'close'], mutationFn: (work: () => Promise<unknown>) => work() });

  // Active Input Time: only while the items are on screen and nothing is being waited for.
  const { setActive, elapsed } = useActiveTimer();
  const waiting = data?.kind === 'draft' && (runs.get(addRunKey(owner))?.busy || [...data.items, ...data.fragments].some((row) => runs.get(row.id)?.busy));
  const reviewing = data?.kind === 'draft' && data.draft.state === 'reviewReady' && !waiting && !closing;
  useEffect(() => { setActive(reviewing); }, [reviewing, setActive]);
  useEffect(() => {
    if (kind !== 'draft') return;
    // Confirm and Discard have already moved the draft on; anything else is "left and resumed later" (§10b).
    return () => { void foodService.leaveReview(id, elapsed()).catch(() => undefined); };
  }, [kind, id, elapsed]);

  /** A failed Confirm's message must not outlive a later save, or hide a newer reason. */
  const forgetFailedLeave = () => { if (leave.isError) leave.reset(); };
  const run = (work: () => Promise<unknown>) => { forgetFailedLeave(); edit.mutate(work); };
  const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
    forgetFailedLeave();
    try { await edit.mutateAsync(work); return true; } catch { return false; }
  };
  /** Checks the sentence on the device, then sends it. The run shows its own error next to the field (FOOD-12). */
  const send = async (key: string, text: string, prepare: () => Promise<Pick<ItemRunInput, 'request' | 'commit'>>): Promise<boolean> => {
    const prepared: Pick<ItemRunInput, 'request' | 'commit'>[] = [];
    const ready = await attempt(async () => { await foodService.checkSentence(owner, text); prepared.push(await prepare()); });
    return ready && prepared[0] ? itemRuns.run({ key, ownerId: id, ...prepared[0] }) : false;
  };
  const mealTime = data ? (data.kind === 'draft' ? data.draft.mealTime : data.entry.mealTime) : null;

  const actions: FoodReviewActions = {
    setMultiplier: (itemId, multiplier) => run(() => foodService.setMultiplier(itemId, multiplier)),
    setExactAmount: (itemId, amount) => run(() => foodService.setExactAmount(itemId, amount)),
    swapItem: (itemId, index, name) => run(() => foodService.swapItem(itemId, index, name)),
    removeItem: (itemId) => run(() => foodService.removeItem(itemId)),
    dropFragment: (fragmentId) => run(() => foodService.dropFragment(id, fragmentId)),
    setSlot: (slot) => run(() => foodService.setSlot(owner, slot)),
    shiftDay: (days) => { if (mealTime !== null) run(() => foodService.setMealTime(owner, shiftCalendarDay(mealTime, days))); },
    setTime: async (text) => {
      const next = mealTime === null ? null : withClockTime(mealTime, text);
      return attempt(async () => {
        if (next === null) throw new FoodError('invalidTime');
        await foodService.setMealTime(owner, next);
      });
    },
    clarifyItem: (itemId, text) => send(itemId, text, async () => {
      const { request, revision } = await foodService.clarificationRequest(itemId, text);
      return { request, commit: (response) => foodService.commitClarification(itemId, revision, response) };
    }),
    addItem: (text) => send(addRunKey(owner), text, async () => ({
      request: foodService.addRequest(text), commit: (response) => foodService.commitAddition(owner, response),
    })),
    clarifyFragment: (fragmentId, text) => send(fragmentId, text, async () => ({
      request: foodService.addRequest(text), commit: (response) => foodService.commitAddition(owner, response, fragmentId),
    })),
    editText: (text) => attempt(() => foodService.editText(id, text)),
    describe: (text) => attempt(() => foodService.describe(id, text)),
    retry: () => run(() => foodService.retry(id)),
    safetyAction: (action) => run(() => foodService.safetyAction(owner, action)),
  };

  const close = async (work: () => Promise<unknown>): Promise<boolean> => {
    if (leave.isPending) return false;
    setClosing(true);
    try { await leave.mutateAsync(work); return true; } catch { setClosing(false); return false; }
  };
  // A meal that is gone or can't be read again must not look current, unless this screen is the one closing it.
  const model: FoodReviewViewModel = data && (closing || !query.isError)
    ? { status: 'ready', ...reviewContent(data, { online, consent, now, runs, cardFor: (sign) => escalationCard(sign, 'foodText') }) }
    : query.error instanceof FoodError && query.error.code === 'notFound' ? { status: 'missing' }
    : query.isError ? { status: 'error', retry: () => { void query.refetch(); } } : { status: 'loading' };
  return {
    model, actions,
    closing: leave.isPending,
    errorText: foodErrorText(leave.error ?? edit.error),
    /** Each resolves true once committed; the route then leaves and the undo toast waits on the tabs. */
    confirm: () => close(() => foodService.confirm(id, elapsed())),
    discard: () => close(() => foodService.discard(id, elapsed())),
    deleteEntry: () => close(() => foodService.deleteEntry(id)),
  };
}
