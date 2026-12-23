import type { DayIntake, DayRange, MealSlot } from '@/lib/contracts/day-intake';
import type { RecognitionRequest, RecognitionResponse } from '@/lib/contracts/ai-proxy';
import { textSignPrecedence } from '@/lib/contracts/warning-signs';
import type { EscalationAction, TextCheckResult, TextCheckSource } from '@/features/safety';
import type { MetricEvent } from '@/features/metrics';
import { createPlanRepository, type PlanState } from '@/features/plan';
import { logEvent } from '@/lib/logger';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { dayKey, deviceOffset, type OffsetAt } from '@/lib/utils/time';
import { FoodError } from '../food.errors';
import { initialProgress, transition, type DraftEffect, type DraftEvent } from '../food.machine';
import {
  acceptedGrams, captureMetricType, fromRecognized, mealFields, mealTimeFromTaken, portionLabel,
  withAlternative, withClarified, withExactAmount, withMultiplier,
} from '../food.rules';
import {
  foodTextSchema, type DraftWithItems, type EntryWithItems, type FoodDraft, type FoodEntry, type FoodItem, type FoodOwner,
} from '../food.schemas';
import { getDayIntakes } from './day-intake';
import { createFoodRepository, inFoodTransaction, type FoodRepository } from './food-repository';
import { newLocalId } from './local-id';
import type { PhotoStore, PickedPhoto } from './photos';

export interface FoodServiceDeps {
  connection?: SqlExecutor;
  now?: () => number;
  newId?: () => string;
  offsetAt?: OffsetAt;
  photos: PhotoStore;
  checkText(text: string, source: TextCheckSource): Promise<TextCheckResult>;
  markOverridden(escalationId: string): Promise<void>;
  dial(target: 'emergency' | 'crisis'): Promise<void>;
  /** Gate Metrics sink; a failure never fails or undoes the entry (DATA-8). */
  recordMetric(event: MetricEvent): Promise<void>;
  offerUndo(offer: { label: string; undo(): Promise<void>; finalize?(): Promise<void> }): void;
  /** Runs after every commit: refreshes reads, and wakes or aborts the queue for the owner's own actions. */
  onCommitted(change: { ownerId: string | null; effects: readonly DraftEffect[] }): void;
}

export type ReviewData =
  | ({ kind: 'draft'; photoUri: string | null } & DraftWithItems)
  | ({ kind: 'entry' } & EntryWithItems);
export type Targets = Pick<PlanState, 'kcalTarget' | 'proteinFloorG'>;
export interface FuelDayData { day: string; drafts: FoodDraft[]; entries: EntryWithItems[]; intake: DayIntake; targets: Targets | null; skippedCount: number }
export interface TodayIntakeData { today: DayIntake; yesterday: DayIntake; pendingCount: number; targets: Targets | null }

const isPending = (draft: FoodDraft) => draft.state !== 'discardPending';
/** A photo whose Send never landed has no Active Input Time, so it goes on as "left and resumed later" (§10b). */
const leftUnsent = (draft: FoodDraft): FoodDraft => (draft.state === 'captured' ? { ...draft, resumed: true } : draft);
/** What the owner typed last: the Describe it sentence once there is one, else the sentence or caption. */
export const currentText = (draft: Pick<FoodDraft, 'text' | 'describedText'>) => draft.describedText ?? draft.text;

export function createFoodService(deps: FoodServiceDeps) {
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? newLocalId;
  const offsetAt = deps.offsetAt ?? deviceOffset;
  const { photos } = deps;
  const read = () => createFoodRepository(deps.connection);
  const write = <T>(work: (repository: FoodRepository) => Promise<T>) => inFoodTransaction(work, deps.connection);
  const committed = (ownerId: string | null, effects: readonly DraftEffect[] = []) => deps.onCommitted({ ownerId, effects });
  const sentence = (text: string): string => {
    const parsed = foodTextSchema.safeParse(text);
    if (!parsed.success) throw new FoodError('invalidState');
    return parsed.data;
  };

  const removePhoto = async (ref: string | null) => {
    if (!ref) return;
    // The launch sweep retries a failed removal; the row that referenced it is already gone.
    try { await photos.remove(ref); } catch { logEvent('record_failure', { errorCode: 'cleanupFailed' }); }
  };

  /** One committed transition. Null when the event didn't apply, so late results change nothing. */
  async function change(draftId: string, event: DraftEvent, edit: (draft: FoodDraft) => FoodDraft = (draft) => draft, result?: RecognitionResponse) {
    return write(async (repository) => {
      const draft = await repository.getDraft(draftId);
      if (!draft) return null;
      const { progress, effects } = transition(draft, event);
      if (progress === draft) return null;
      const next = { ...edit(draft), ...progress };
      if (effects.includes('storeResult')) {
        if (!result) throw new FoodError('invalidState');
        await repository.replaceItems({ kind: 'draft', id: draftId }, result.items.map((item) => fromRecognized(item, newId)));
        await repository.replaceFragments(draftId, result.unresolvedFragments.map((text) => ({ id: newId(), text })));
      }
      await repository.updateDraft(next);
      return { draft: next, effects };
    });
  }
  async function act(draftId: string, event: DraftEvent, edit?: (draft: FoodDraft) => FoodDraft): Promise<FoodDraft> {
    const result = await change(draftId, event, edit);
    if (!result) throw new FoodError('invalidState');
    committed(draftId, result.effects);
    return result.draft;
  }

  // ---- Safety (FOOD-12): every food text, after its commit and before any send ----

  const checks = new Map<string, Promise<void>>();
  /** Where Confirm or its undo took a meal, by its old id: a sentence still being checked must follow it. */
  const movedTo = new Map<string, FoodOwner>();
  /** Deleted entries that Undo can still bring back, with the match found meanwhile. */
  const undoable = new Map<string, Pick<FoodEntry, 'warningSign' | 'escalationId'> | null>();
  type OpenSign = Pick<FoodEntry, 'warningSign' | 'escalationId'>;
  /** A meal shows one card. A later, milder sign never replaces an open one that ranks above it (SAFE-4). */
  const strongest = (open: OpenSign, match: OpenSign | null): OpenSign | null =>
    match?.warningSign && open.warningSign && textSignPrecedence.indexOf(open.warningSign) < textSignPrecedence.indexOf(match.warningSign) ? null : match;
  async function storeMatch(owner: FoodOwner, result: TextCheckResult, checkedText?: string | null) {
    await write(async (repository) => {
      const match = result.status === 'matched' ? { warningSign: result.sign, escalationId: result.escalationId } : null;
      const seen = new Set<string>();
      for (let at: FoodOwner | undefined = owner; at && !seen.has(at.id); at = movedTo.get(at.id)) {
        seen.add(at.id);
        if (at.kind === 'draft') {
          const draft = await repository.getDraft(at.id);
          if (!draft) continue;
          // An edit during the check leaves the new text unchecked, so it gets its own pass.
          const textChecked = draft.textChecked || (checkedText !== undefined && currentText(draft) === checkedText);
          await repository.updateDraft({ ...draft, ...strongest(draft, match), textChecked });
          return;
        }
        const entry = await repository.getEntry(at.id);
        if (entry) {
          if (match) await repository.updateEntry({ ...entry, ...strongest(entry, match) });
          return;
        }
        if (match && undoable.has(at.id)) {
          const held = undoable.get(at.id);
          undoable.set(at.id, held ? strongest(held, match) ?? held : match);
        }
      }
    });
    committed(null);
  }
  /** Runs once per text, however many callers ask at the same time: a match writes one escalation record. */
  function ensureChecked(draftId: string): Promise<void> {
    const running = checks.get(draftId);
    if (running) return running;
    const work = (async () => {
      for (;;) {
        const draft = await read().getDraft(draftId);
        if (!draft || draft.textChecked) return;
        const text = currentText(draft);
        await storeMatch({ kind: 'draft', id: draftId }, text === null ? { status: 'clear' } : await deps.checkText(text, 'foodText'), text);
      }
    })().finally(() => { checks.delete(draftId); });
    checks.set(draftId, work);
    return work;
  }
  const checkQuietly = (draftId: string) => ensureChecked(draftId).catch(() => undefined);

  // ---- Capture (FOOD-1, FOOD-2) ----

  /** Captures wait for the launch sweep, which must never see a photo whose draft isn't committed yet. */
  let recovery: Promise<void> | null = null;

  const newDraft = (id: string, mealTime: number, capturedAt: number): Omit<FoodDraft, 'captureType' | 'text' | 'photoRef' | 'textChecked'> => ({
    id, ...initialProgress, ...mealFields(mealTime, offsetAt), capturedAt, describedText: null,
    warningSign: null, escalationId: null, activeInputMs: 0, corrections: 0, resumed: false,
  });

  /** An item edit on a draft is one correction (UX-4); on an entry it only marks the entry as changed. */
  async function countEdit(repository: FoodRepository, owner: FoodOwner) {
    if (owner.kind === 'draft') {
      const draft = await repository.getDraft(owner.id);
      if (draft?.state !== 'reviewReady') throw new FoodError('invalidState');
      await repository.updateDraft({ ...draft, corrections: draft.corrections + 1 });
    } else {
      const entry = await repository.getEntry(owner.id);
      if (!entry) throw new FoodError('notFound');
      await repository.updateEntry({ ...entry, revision: entry.revision + 1 });
    }
  }
  async function editItem(itemId: string, edit: (item: FoodItem) => FoodItem | null) {
    await write(async (repository) => {
      const found = await repository.getItem(itemId);
      if (!found) throw new FoodError('notFound');
      const next = edit(found.item);
      if (!next) throw new FoodError('invalidState');
      if (next === found.item) return; // Nothing to change, so no correction to count.
      await countEdit(repository, found.owner);
      await repository.updateItem(next);
    });
    committed(null);
  }
  /** Text the model couldn't place is kept visible on the item instead of dropped silently (FOOD-5). */
  const withLeftovers = (item: FoodItem, fragments: readonly string[]): FoodItem =>
    fragments.length ? { ...item, assumptions: [...item.assumptions, ...fragments.map((text) => `Not included: “${text}”`)] } : item;

  async function editMeal(owner: FoodOwner, edit: (meal: { mealTime: number; mealSlot: MealSlot; mealSlotEdited: boolean }) => Partial<Pick<FoodEntry, 'mealTime' | 'day' | 'mealSlot' | 'mealSlotEdited'>>) {
    await write(async (repository) => {
      if (owner.kind === 'draft') {
        const draft = await repository.getDraft(owner.id);
        if (!draft || !isPending(draft)) throw new FoodError('notFound');
        await repository.updateDraft({ ...draft, ...edit(draft) });
      } else {
        const entry = await repository.getEntry(owner.id);
        if (!entry) throw new FoodError('notFound');
        await repository.updateEntry({ ...entry, ...edit(entry), revision: entry.revision + 1 });
      }
    });
    committed(null);
  }

  /** Later days keep the targets that applied then; a plan edit never rewrites an old day's remaining kcal. */
  async function readTargets(tx: Parameters<typeof createPlanRepository>[0], day: string): Promise<Targets | null> {
    const { rows, skippedCount } = await createPlanRepository(tx).listVersions();
    // Any version may be the unreadable one, so an older target must not stand in for it.
    if (skippedCount) return null;
    const version = rows.find((candidate) => dayKey(candidate.createdAt, offsetAt) <= day) ?? rows.at(-1);
    return version ? { kcalTarget: version.snapshot.kcalTarget, proteinFloorG: version.snapshot.proteinFloorG } : null;
  }

  /**
   * Recognition wait of each reviewable draft, for capture-to-confirmed (§10b). Memory is enough: a draft left ready
   * for review by an earlier launch counts as resumed, which has no such figure.
   */
  const waits = new Map<string, number>();
  function measure(event: MetricEvent) {
    void deps.recordMetric(event).catch(() => logEvent('record_failure', { errorCode: 'metricTrackingFailed' }));
  }

  const service = {
    /** Saves the picked photo and its draft; nothing is sent until `submit`. */
    async capturePhoto(photo: PickedPhoto): Promise<FoodDraft> {
      await recovery;
      const id = newId();
      const capturedAt = now();
      const photoRef = await photos.store(photo, id);
      const draft: FoodDraft = {
        ...newDraft(id, mealTimeFromTaken(capturedAt, photo.takenAt), capturedAt),
        captureType: 'photo', text: null, photoRef, textChecked: true,
      };
      try { await write((repository) => repository.insertDraft(draft)); } catch (error) { await removePhoto(photoRef); throw error; }
      committed(id);
      return draft;
    },
    /** Commits the sentence, then hands it to the queue. */
    async captureSentence(input: { text: string; activeInputMs: number; consent: boolean }): Promise<FoodDraft> {
      const at = now();
      const captured: FoodDraft = { ...newDraft(newId(), at, at), captureType: 'sentence', text: sentence(input.text), photoRef: null, textChecked: false, activeInputMs: input.activeInputMs };
      const { progress, effects } = transition(captured, { type: 'submitted', consent: input.consent });
      const draft = { ...captured, ...progress };
      await write((repository) => repository.insertDraft(draft));
      committed(draft.id, effects);
      await checkQuietly(draft.id);
      return draft;
    },
    /** Sends a saved photo draft, with its optional caption. */
    async submitPhoto(draftId: string, input: { caption: string; activeInputMs: number; consent: boolean }): Promise<FoodDraft> {
      const caption = input.caption.trim() ? sentence(input.caption) : null;
      const draft = await act(draftId, { type: 'submitted', consent: input.consent }, (current) => ({
        ...current, text: caption, textChecked: caption === null, activeInputMs: input.activeInputMs,
      }));
      await checkQuietly(draftId);
      return draft;
    },
    /** True only for the first draft that waits for consent, so declining isn't asked again after every meal. */
    async isFirstAwaitingConsent(draftId: string): Promise<boolean> {
      const { rows } = await read().listDrafts({ states: ['awaitingConsent'] });
      return rows.every((draft) => draft.id === draftId);
    },

    // ---- Queue contract ----

    async apply(draftId: string, event: DraftEvent, result?: RecognitionResponse, waitedMs?: number): Promise<FoodDraft | null> {
      const changed = await change(draftId, event, undefined, result);
      if (changed && waitedMs !== undefined) waits.set(draftId, waitedMs);
      if (changed) committed(null);
      return changed?.draft ?? null;
    },
    async pending(): Promise<FoodDraft[]> {
      return (await read().listDrafts({ states: ['queued', 'couldntProcess', 'inFlight', 'awaitingConsent'] })).rows;
    },
    ensureChecked,

    // ---- Draft actions ----

    /** A draft that is already queued (offline) or being sent has nothing to change: Retry then only wakes the queue. */
    async retry(draftId: string) {
      const result = await change(draftId, { type: 'retry' }, leftUnsent);
      committed(draftId, result?.effects ?? ['wakeQueue']);
    },
    /** Replaces the text that is sent: the caption or sentence, or the Describe it sentence once there is one. */
    async editText(draftId: string, text: string) {
      const value = sentence(text);
      await act(draftId, { type: 'contentEdited' }, (draft) => ({
        ...draft, ...(draft.describedText === null ? { text: value } : { describedText: value }), textChecked: false,
      }));
      await checkQuietly(draftId);
    },
    /** FOOD-7: adds a sentence to the same draft and re-runs it. */
    async describe(draftId: string, text: string) {
      const value = sentence(text);
      await act(draftId, { type: 'contentEdited' }, (draft) => ({ ...draft, describedText: value, textChecked: false }));
      await checkQuietly(draftId);
    },
    /** One tap, no dialog. The row stays `discardPending` for the undo window, so a crash still finishes it. */
    async discard(draftId: string, reviewMs?: number) {
      // From an open review, an undone discard counts as left and resumed later, like `leaveReview`.
      const draft = await act(draftId, { type: 'discarded', now: now() }, (current) => (reviewMs !== undefined && current.state === 'reviewReady'
        ? { ...current, activeInputMs: current.activeInputMs + reviewMs, resumed: true } : leftUnsent(current)));
      deps.offerUndo({
        label: 'Draft discarded',
        undo: async () => { await act(draftId, { type: 'discardUndone' }); },
        finalize: async () => {
          await write((repository) => repository.deleteDraft(draftId));
          await removePhoto(draft.photoRef);
        },
      });
    },
    /** The review was left before Confirm: keeps its active time and marks the draft as resumed later (§10b). Leaving during recognition isn't. */
    async leaveReview(draftId: string, activeMs: number) {
      await write(async (repository) => {
        const draft = await repository.getDraft(draftId);
        if (draft?.state === 'reviewReady') await repository.updateDraft({ ...draft, activeInputMs: draft.activeInputMs + activeMs, resumed: true });
      });
    },

    // ---- Review edits (FOOD-5, FOOD-8); each one commits on its own ----

    setMultiplier: (itemId: string, multiplier: number) => editItem(itemId, (item) => withMultiplier(item, multiplier)),
    setExactAmount: (itemId: string, amount: number | null) => editItem(itemId, (item) => withExactAmount(item, amount)),
    /** `name` is the alternative as shown. A second tap on it finds the swap done, and must not swap back. */
    swapItem: (itemId: string, index: number, name: string) => editItem(itemId, (item) =>
      item.name === name && item.alternatives[index]?.name !== name ? item : withAlternative(item, index)),
    async removeItem(itemId: string) {
      await write(async (repository) => {
        const found = await repository.getItem(itemId);
        // A second tap finds it gone: one removal is one correction, and the meal is still there.
        if (!found) return;
        if (found.owner.kind === 'entry') {
          const { rows, skippedCount } = await repository.listItems(found.owner);
          if (rows.length + skippedCount <= 1) throw new FoodError('lastItem');
        }
        await countEdit(repository, found.owner);
        await repository.deleteItem(itemId);
      });
      committed(null);
    },
    async dropFragment(draftId: string, fragmentId: string) {
      await write(async (repository) => {
        // A second tap finds it gone: one drop is one correction.
        if (await repository.deleteFragment(fragmentId)) await countEdit(repository, { kind: 'draft', id: draftId });
      });
      committed(null);
    },
    setSlot: (owner: FoodOwner, mealSlot: MealSlot) => editMeal(owner, () => ({ mealSlot, mealSlotEdited: true })),
    /** The slot follows the time until the owner picks one. */
    async setMealTime(owner: FoodOwner, mealTime: number) {
      if (mealTime > now()) throw new FoodError('invalidTime');
      await editMeal(owner, (meal) => {
        const fields = mealFields(mealTime, offsetAt);
        return meal.mealSlotEdited ? { mealTime, day: fields.day } : fields;
      });
    },

    // ---- Item-level recognition: requests, and commits that refuse a changed owner ----

    async clarificationRequest(itemId: string, text: string): Promise<{ request: RecognitionRequest; revision: number }> {
      const found = await read().getItem(itemId);
      if (!found) throw new FoodError('notFound');
      const { item } = found;
      const grams = acceptedGrams(item);
      const scaled = item.exactAmount ?? (item.portion.amount === null ? null : item.portion.amount * item.multiplier);
      return {
        revision: item.revision,
        request: {
          mode: 'clarification', text: sentence(text),
          item: { name: item.name, preparation: item.preparation, portion: { text: portionLabel(item), amount: scaled, unit: item.portion.unit, grams } },
        },
      };
    },
    addRequest: (text: string): RecognitionRequest => ({ mode: 'addItem', text: sentence(text) }),
    /** The one check for text that isn't stored on the draft: clarify and add-by-sentence. */
    async checkSentence(owner: FoodOwner, text: string) {
      const result = await deps.checkText(sentence(text), 'foodText');
      if (result.status === 'matched') await storeMatch(owner, result);
    },
    async commitClarification(itemId: string, revision: number, response: RecognitionResponse): Promise<boolean> {
      const recognized = response.items[0];
      if (!recognized) return false;
      const done = await write(async (repository) => {
        const found = await repository.getItem(itemId);
        if (!found || found.item.revision !== revision) return false;
        if (found.owner.kind === 'draft' && (await repository.getDraft(found.owner.id))?.state !== 'reviewReady') return false;
        await countEdit(repository, found.owner);
        await repository.updateItem(withLeftovers(withClarified(found.item, recognized), response.unresolvedFragments));
        return true;
      });
      if (done) committed(null);
      return done;
    },
    /** Adds the recognized items; with `fragmentId` they replace that unresolved fragment. */
    async commitAddition(owner: FoodOwner, response: RecognitionResponse, fragmentId?: string): Promise<boolean> {
      const items = response.items.map((item): FoodItem => ({ ...fromRecognized(item, newId), userEdited: true }));
      const last = items.at(-1);
      if (!last) return false;
      const done = await write(async (repository) => {
        if (owner.kind === 'draft') {
          if ((await repository.getDraft(owner.id))?.state !== 'reviewReady') return false;
          if (fragmentId !== undefined && !await repository.deleteFragment(fragmentId)) return false;
          if (response.unresolvedFragments.length) {
            await repository.appendFragments(owner.id, response.unresolvedFragments.map((text) => ({ id: newId(), text })));
          }
        } else {
          if (!await repository.getEntry(owner.id)) return false;
          // Entries keep no fragments, so leftovers stay readable on the added item.
          items[items.length - 1] = withLeftovers(last, response.unresolvedFragments);
        }
        await countEdit(repository, owner);
        await repository.appendItems(owner, items);
        return true;
      });
      if (done) committed(null);
      return done;
    },

    // ---- Confirm and entries (FOOD-9, UX-12) ----

    /** One transaction turns the draft into an entry; the photo goes when the undo window closes. */
    async confirm(draftId: string, reviewMs: number): Promise<string> {
      const entryId = newId();
      const { draft, fragments } = await write(async (repository) => {
        const found = await repository.readDraft(draftId);
        if (!found) throw new FoodError('notFound');
        if (found.draft.state !== 'reviewReady') throw new FoodError('invalidState');
        if (!found.items.length) throw new FoodError('noItems');
        const { captureType, text, describedText, mealTime, day, mealSlot, mealSlotEdited, warningSign, escalationId } = found.draft;
        await repository.insertEntry({
          id: entryId, captureType, text, describedText, mealTime, day, mealSlot, mealSlotEdited, warningSign, escalationId,
          confirmedAt: now(), revision: 0,
        });
        await repository.moveItems({ kind: 'draft', id: draftId }, { kind: 'entry', id: entryId });
        // The owner confirms without the readable fragments (FOOD-5); one that can't be read was never shown, so it stays.
        const stored = await repository.copyFragments(draftId);
        await repository.keepUnreadableFragments(draftId, entryId);
        await repository.deleteDraft(draftId);
        // Inside the transaction, because a waiting check may write right after it.
        movedTo.set(draftId, { kind: 'entry', id: entryId });
        return { draft: found.draft, fragments: stored };
      });
      committed(draftId);
      const activeMs = Math.max(0, Math.round(draft.activeInputMs + reviewMs));
      measure({ event_type: captureMetricType(draft), duration_ms: activeMs });
      const waitedMs = waits.get(draftId);
      waits.delete(draftId);
      if (waitedMs !== undefined && !draft.resumed) {
        measure({ event_type: `capture_to_confirmed_${draft.captureType}` as const, duration_ms: activeMs + waitedMs });
      }
      deps.offerUndo({
        label: 'Meal saved',
        undo: async () => {
          await write(async (repository) => {
            const entry = await repository.getEntry(entryId);
            if (!entry) throw new FoodError('notFound');
            const { mealTime, day, mealSlot, mealSlotEdited, warningSign, escalationId } = entry;
            // Confirming again is a resumed draft, so it doesn't enter the medians twice. Its input time so far is
            // already recorded, so it starts at 0 and the daily total doesn't count it twice either.
            await repository.insertDraft({ ...draft, mealTime, day, mealSlot, mealSlotEdited, warningSign, escalationId, activeInputMs: 0, resumed: true });
            await repository.restoreRows(fragments);
            await repository.moveItems({ kind: 'entry', id: entryId }, { kind: 'draft', id: draftId });
            // Takes the kept fragments with it: their originals are back on the draft.
            await repository.deleteEntry(entryId);
            movedTo.set(entryId, { kind: 'draft', id: draftId });
          });
          committed(draftId);
        },
        finalize: () => removePhoto(draft.photoRef),
      });
      return entryId;
    },
    async deleteEntry(entryId: string) {
      const removed = await write(async (repository) => {
        const stored = await repository.copyEntry(entryId);
        if (!await repository.deleteEntry(entryId)) throw new FoodError('notFound');
        undoable.set(entryId, null);
        return stored;
      });
      committed(entryId);
      deps.offerUndo({
        label: 'Entry deleted',
        undo: async () => {
          await write(async (repository) => {
            await repository.restoreRows(removed);
            const match = undoable.get(entryId);
            const entry = match ? await repository.getEntry(entryId) : null;
            if (entry && match) await repository.updateEntry({ ...entry, ...strongest(entry, match) });
          });
          undoable.delete(entryId);
          committed(entryId);
        },
        finalize: async () => { undoable.delete(entryId); },
      });
    },

    /**
     * Dialling leaves the card open; the other actions close it. The meal itself is never held back. The override is
     * recorded first, so when that fails nothing has changed and the card is still there to tap again.
     */
    async safetyAction(owner: FoodOwner, action: EscalationAction) {
      if (action === 'callEmergency' || action === 'callCrisis') return deps.dial(action === 'callEmergency' ? 'emergency' : 'crisis');
      const shown = owner.kind === 'draft' ? await read().getDraft(owner.id) : await read().getEntry(owner.id);
      if (!shown) return;
      if (action === 'notWhatIMeant' && shown.escalationId !== null) await deps.markOverridden(shown.escalationId);
      // A newer match may have replaced the card meanwhile; that one stays open.
      const same = (meal: Pick<FoodEntry, 'warningSign' | 'escalationId'>) => meal.warningSign === shown.warningSign && meal.escalationId === shown.escalationId;
      await write(async (repository) => {
        if (owner.kind === 'draft') {
          const draft = await repository.getDraft(owner.id);
          if (draft && same(draft)) await repository.updateDraft({ ...draft, warningSign: null, escalationId: null });
        } else {
          const entry = await repository.getEntry(owner.id);
          if (entry && same(entry)) await repository.updateEntry({ ...entry, warningSign: null, escalationId: null });
        }
      });
      committed(null);
    },

    // ---- Reads ----

    async readReview(owner: FoodOwner): Promise<ReviewData> {
      if (owner.kind === 'entry') {
        const found = await read().readEntry(owner.id);
        if (!found) throw new FoodError('notFound');
        return { kind: 'entry', ...found };
      }
      const found = await read().readDraft(owner.id);
      if (!found || !isPending(found.draft)) throw new FoodError('notFound');
      return { kind: 'draft', ...found, photoUri: found.draft.photoRef ? await photos.uri(found.draft.photoRef) : null };
    },
    /** Today lists every pending draft, whatever its day, so none is ever out of sight; other days list their own. */
    async readDay(day: string, today: string): Promise<FuelDayData> {
      return (deps.connection ?? requireRecord()).transaction(async (tx) => {
        const repository = createFoodRepository(tx);
        const range: DayRange = { from: day, to: day };
        const drafts = await repository.listDrafts(day === today ? {} : { day });
        const entries = await repository.listEntries(range);
        const [intake] = await getDayIntakes(range, tx);
        if (!intake) throw new FoodError('readFailed');
        return {
          day, drafts: drafts.rows.filter(isPending), entries: entries.rows, intake, targets: await readTargets(tx, day),
          skippedCount: drafts.skippedCount + entries.skippedCount + entries.rows.reduce((sum, entry) => sum + entry.skippedCount, 0),
        };
      });
    },
    async readToday(today: string, yesterday: string): Promise<TodayIntakeData> {
      return (deps.connection ?? requireRecord()).transaction(async (tx) => {
        const [before, current] = await getDayIntakes({ from: yesterday, to: today }, tx);
        if (!before || !current) throw new FoodError('readFailed');
        const drafts = await createFoodRepository(tx).listDrafts();
        return {
          today: current, yesterday: before, targets: await readTargets(tx, today),
          pendingCount: drafts.rows.filter(isPending).length + drafts.skippedCount,
        };
      });
    },

    // ---- Launch recovery ----

    /**
     * Once per launch: finishes discards a crash interrupted, sends captures that never got their Send tap,
     * checks unchecked text and removes photos no draft refers to (including confirmed ones).
     */
    recover(consent: () => Promise<boolean>): Promise<void> {
      recovery ??= (async () => {
        const { rows } = await read().listDrafts();
        for (const draft of rows) {
          if (draft.state === 'discardPending') await write((repository) => repository.deleteDraft(draft.id));
          else {
            if (draft.state === 'captured') await change(draft.id, { type: 'submitted', consent: await consent() }, leftUnsent);
            // Ready before this launch, so it was left; a killed app never got to say so through `leaveReview`.
            else if (draft.state === 'reviewReady') await service.leaveReview(draft.id, 0);
            await checkQuietly(draft.id);
          }
        }
        await photos.sweep(new Set(await read().photoRefs()));
        committed(null);
      })().catch(() => logEvent('record_failure', { errorCode: 'cleanupFailed' }));
      return recovery;
    },
    /** Erase only: the next record gets its own launch recovery. */
    async reset(): Promise<void> {
      await recovery;
      await Promise.allSettled(checks.values());
      recovery = null;
      movedTo.clear();
      undoable.clear();
      waits.clear();
    },
    isClear: () => recovery === null && checks.size === 0 && waits.size === 0,
  };
  return service;
}
export type FoodService = ReturnType<typeof createFoodService>;
