import type { ProxyErrorCode, RecognitionRequest, RecognitionResponse, RecognitionService } from '@/lib/contracts/ai-proxy';
import { attemptRecognition, type SetTimer } from './recognition-attempt';

export type ItemRunError = ProxyErrorCode | 'nothingRecognized' | 'stale' | 'notSaved';
export interface ItemRunState { busy: boolean; error: ItemRunError | null }
export interface ItemRunInput {
  /** Identifies the control the run belongs to; a new run for the same key replaces the old one. */
  key: string;
  ownerId: string;
  request: RecognitionRequest;
  /** Returns false when the owner or item changed underneath it. */
  commit(response: RecognitionResponse): Promise<boolean>;
}
export interface ItemRunsDeps {
  recognition: RecognitionService; isOnline(): Promise<boolean>; consentGranted(): Promise<boolean>; setTimer: SetTimer;
}
interface Slot { ownerId: string; controller: AbortController; state: ItemRunState }

/**
 * Clarify and add-by-sentence: online only, never queued, and independent of the screen that started them.
 * A run may act only while its slot is still the one stored under its key.
 */
export function createItemRuns(deps: ItemRunsDeps) {
  const slots = new Map<string, Slot>();
  const tasks = new Set<Promise<boolean>>();
  const listeners = new Set<() => void>();
  let current: ReadonlyMap<string, ItemRunState> = new Map();

  const publish = () => {
    current = new Map([...slots].map(([key, slot]) => [key, slot.state]));
    for (const listener of [...listeners]) listener();
  };
  const drop = (matches: (slot: Slot) => boolean) => {
    const dropped = [...slots].filter(([, slot]) => matches(slot));
    if (!dropped.length) return;
    // Removed first: whatever the abort triggers already sees the slot gone.
    for (const [key] of dropped) slots.delete(key);
    for (const [, slot] of dropped) slot.controller.abort();
    publish();
  };

  async function execute(input: ItemRunInput, slot: Slot): Promise<boolean> {
    const owns = () => slots.get(input.key) === slot && !slot.controller.signal.aborted;
    const settle = (error: ItemRunError | null): boolean => {
      if (owns()) {
        if (error) slots.set(input.key, Object.assign(slot, { state: { busy: false, error } }));
        else slots.delete(input.key);
        publish();
      }
      return error === null;
    };
    try {
      const online = await deps.isOnline();
      if (!owns()) return false;
      if (!online) return settle('offline');
      const granted = await deps.consentGranted();
      if (!owns()) return false;
      if (!granted) return settle('consentRequired');
    } catch {
      return settle('upstream');
    }
    const result = await attemptRecognition({
      service: deps.recognition, request: input.request, signal: slot.controller.signal, setTimer: deps.setTimer,
    });
    if (!owns() || result.kind === 'aborted') return false;
    if (result.kind === 'failed') return settle(result.code);
    if (result.response.outcome === 'nothingRecognized') return settle('nothingRecognized');
    try {
      return settle(await input.commit(result.response) ? null : 'stale');
    } catch {
      return settle('notSaved');
    }
  }

  return {
    /** Resolves true only after a commit; every other outcome is in `snapshot` or was replaced or aborted. */
    run(input: ItemRunInput): Promise<boolean> {
      const replaced = slots.get(input.key);
      const slot: Slot = { ownerId: input.ownerId, controller: new AbortController(), state: { busy: true, error: null } };
      slots.set(input.key, slot);
      replaced?.controller.abort();
      publish();
      const task = execute(input, slot);
      tasks.add(task);
      void task.finally(() => tasks.delete(task));
      return task;
    },
    /** Also forgets the owner's errors. */
    abortOwner(ownerId: string): void { drop((slot) => slot.ownerId === ownerId); },
    /** Resolves once nothing is running, commits included; for revoke and erase. */
    async abortAll(): Promise<void> {
      drop(() => true);
      await Promise.all([...tasks]);
    },
    clearError(key: string): void {
      const slot = slots.get(key);
      if (!slot || slot.state.busy) return;
      slots.delete(key);
      publish();
    },
    /** The same reference until something changes, for useSyncExternalStore. */
    snapshot: (): ReadonlyMap<string, ItemRunState> => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
export type ItemRuns = ReturnType<typeof createItemRuns>;
