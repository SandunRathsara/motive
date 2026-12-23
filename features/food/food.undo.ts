/** UX-12: one-tap undo for 5 s after a confirm, a discard or an entry delete. No confirmation dialog. */
export const foodUndoWindowMs = 5_000;

export interface FoodUndoOffer {
  label: string;
  accessibilityLabel: string;
  deadlineMs: number;
  /** Why the last undo failed. It lives with the window, so it goes when the window closes or a newer offer replaces it. */
  error?: unknown;
  /** Applies the committed inverse; a rejection re-opens the window. */
  undo(): Promise<void>;
  /** Runs once when the window closes without an undo, for example to delete the photo. Never rejects. */
  finalize?(): Promise<void>;
}

type Listener = () => void;
const listeners = new Set<Listener>();
const finalizing = new Set<Promise<void>>();
let current: FoodUndoOffer | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function publish(next: FoodUndoOffer | null) {
  current = next;
  if (timer) clearTimeout(timer);
  timer = null;
  if (next) {
    timer = setTimeout(() => { if (current === next) close(); }, Math.max(0, next.deadlineMs - Date.now()));
    // Never keep a test runner or the process alive for a toast.
    (timer as { unref?: () => void }).unref?.();
  }
  for (const listener of listeners) listener();
}

function finalize(offer: FoodUndoOffer | null) {
  if (!offer?.finalize) return;
  const work: Promise<void> = offer.finalize().catch(() => undefined).finally(() => { finalizing.delete(work); });
  finalizing.add(work);
}

/** The window is over: the offer goes away and its deferred deletion runs. */
function close() {
  const closing = current;
  publish(null);
  finalize(closing);
}

/**
 * One shared offer (the newest wins), outside React so the toast survives leaving the review screen. A crash
 * inside the window is covered by the launch sweep, which finishes the same deferred deletions.
 */
export const foodUndo = {
  offer(input: Pick<FoodUndoOffer, 'label' | 'undo' | 'finalize'>, now = Date.now()): void {
    const replaced = current;
    publish({ ...input, accessibilityLabel: `Undo. ${input.label}`, deadlineMs: now + foodUndoWindowMs });
    finalize(replaced);
  },
  /** Takes the offer and applies it. A failed undo puts the offer back, so nothing is deleted behind it. */
  async undo(): Promise<boolean> {
    const taken = current;
    if (!taken) return false;
    publish(null);
    try { await taken.undo(); return true; } catch (error) {
      if (current) { finalize(taken); publish({ ...current, error }); }
      else publish({ ...taken, error, deadlineMs: Date.now() + foodUndoWindowMs });
      throw error;
    }
  },
  get: () => current,
  subscribe(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  /** Erase only: the record and photo directory are about to be removed, so nothing is finalized. */
  async clear(): Promise<void> { publish(null); await Promise.all(finalizing); },
  isClear: () => current === null && finalizing.size === 0,
};
