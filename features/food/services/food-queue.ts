import type { ProxyErrorCode, RecognitionRequest, RecognitionResponse, RecognitionService } from '@/lib/contracts/ai-proxy';
import type { DraftEvent } from '../food.machine';
import type { FoodDraft } from '../food.schemas';
import { attemptRecognition, type SetTimer } from './recognition-attempt';

export interface FoodQueueDeps {
  recognition: RecognitionService;
  /** One committed transition; null when it did not apply. `result` is stored with `recognized`, which also carries its wait. */
  apply(draftId: string, event: DraftEvent, result?: RecognitionResponse, waitedMs?: number): Promise<FoodDraft | null>;
  /** queued, couldntProcess, inFlight and awaitingConsent drafts, oldest captured first. */
  pending(): Promise<FoodDraft[]>;
  request(draft: FoodDraft): Promise<RecognitionRequest | null>;
  /** The on-device Warning Sign check runs before anything is sent (SAFE-3). */
  beforeSend(draft: FoodDraft): Promise<void>;
  consentGranted(): Promise<boolean>;
  isOnline(): Promise<boolean>;
  recordMetric(type: 'recognition_wait' | 'recognition_timeout' | 'recognition_failed', durationMs: number): void;
  now(): number;
  setTimer: SetTimer;
}
export interface FoodQueue {
  /** Recovers inFlight → queued, then runs. Idempotent; resolves once recovery was attempted. */
  start(): Promise<void>;
  /** Aborts, and resolves once nothing is running; for erase. */
  stop(): Promise<void>;
  wake(): void;
  /** Background aborts the run back to queued; foreground resets backoff and wakes. */
  setForeground(active: boolean): void;
  /** Reconnecting resets backoff and wakes; going offline aborts nothing: the send fails with a typed error. */
  setOnline(online: boolean): void;
  /** Revoking aborts at once and moves drafts to awaitingConsent; granting moves them to queued. */
  consentChanged(granted: boolean): Promise<void>;
  abort(draftId: string): void;
}

/** After a storage failure, or while offline in case a connectivity event is missed. */
const recheckMs = 60_000;
const longestWaitMs = 5 * 60_000;
/** Not failures of recognition itself. */
const unmeasured: ReadonlySet<ProxyErrorCode> = new Set<ProxyErrorCode>(['cancelled', 'consentRequired', 'notConfigured', 'offline']);

/**
 * The foreground recognition queue (FOOD-2, FOOD-7). One loop makes passes over the stored drafts and one run is in
 * flight at a time. State lives in the record, so every step is a committed transition that is ignored when the draft
 * has moved on; the in-memory abort token covers what a revision can't: background, revoke, stop and discard.
 */
export function createFoodQueue(deps: FoodQueueDeps): FoodQueue {
  let running = false;
  let foreground = true;
  let online = true;
  /** Asks the loop for another pass. */
  let dirty = false;
  /** Like `dirty`, but from outside our own transitions, so it also survives a failed pass. */
  let nudged = false;
  let looping = false;
  let resetBackoff = false;
  let current: { draftId: string; controller: AbortController } | null = null;
  let starting: Promise<void> | null = null;
  let recovery: Promise<void> | null = null;
  let cancelTimer: (() => void) | null = null;
  /** Drafts the adapter refused for consent although it reads as granted: left alone until consent or foreground changes. */
  const refused = new Set<string>();
  /** Everything `stop` waits for. These never reject. */
  const tasks = new Set<Promise<void>>();

  const live = () => running && foreground;
  const track = (task: Promise<void>): Promise<void> => {
    tasks.add(task);
    void task.finally(() => tasks.delete(task));
    return task;
  };
  const clearTimer = () => { cancelTimer?.(); cancelTimer = null; };

  function wake(): void {
    if (!live()) return;
    dirty = true;
    if (looping) return;
    clearTimer();
    looping = true;
    track(loop());
  }
  function nudge(): void {
    nudged = true;
    wake();
  }

  async function loop(): Promise<void> {
    while (live() && dirty) {
      dirty = false;
      nudged = false;
      let wait: number | null;
      try {
        wait = await pass();
      } catch {
        // Our own transitions wake the queue too: honouring those here could repeat a failing send without a pause.
        dirty = nudged;
        wait = recheckMs;
      }
      if (wait !== null && !dirty && live()) {
        clearTimer();
        cancelTimer = deps.setTimer(() => { cancelTimer = null; wake(); }, Math.min(Math.max(wait, 0), longestWaitMs));
      }
    }
    // Same synchronous step as the check above, so no wake can fall between them.
    looping = false;
  }

  /** A run that no longer exists (crash, relaunch, failed write) left its draft inFlight. Shared until it fails. */
  function recover(): Promise<void> {
    if (recovery) return recovery;
    const attempt: Promise<void> = (async () => {
      for (const draft of await deps.pending()) {
        if (draft.state === 'inFlight') await deps.apply(draft.id, { type: 'interrupted' });
      }
    })().catch((error: unknown) => {
      if (recovery === attempt) recovery = null;
      throw error;
    });
    recovery = attempt;
    return attempt;
  }

  /** @returns true when a draft changed state. */
  async function reconcileConsent(drafts: readonly FoodDraft[], granted: boolean): Promise<boolean> {
    let moved = false;
    for (const draft of drafts) {
      const applies = granted ? draft.state === 'awaitingConsent' && !refused.has(draft.id) : draft.state !== 'awaitingConsent';
      if (applies && await deps.apply(draft.id, { type: granted ? 'consentGranted' : 'consentMissing' })) moved = true;
    }
    return moved;
  }

  /** Runs everything that is due. @returns ms until the next retry, or null when only a wake can bring work. */
  async function pass(): Promise<number | null> {
    await recover();
    if (resetBackoff) {
      resetBackoff = false;
      try {
        for (const draft of await deps.pending()) {
          if (draft.state === 'couldntProcess') await deps.apply(draft.id, { type: 'backoffReset' });
        }
      } catch (error) {
        resetBackoff = true;
        throw error;
      }
    }
    const skipped = new Set<string>();
    while (live()) {
      const granted = await deps.consentGranted();
      const drafts = await deps.pending();
      if (!live()) return null;
      const moved = await reconcileConsent(drafts, granted);
      if (!granted) return null;
      if (moved) continue;
      const waiting = drafts.filter((draft) => (draft.state === 'queued' || draft.state === 'couldntProcess') && !skipped.has(draft.id));
      if (!waiting.length) return null;
      if (!await deps.isOnline()) {
        online = false;
        return recheckMs;
      }
      if (!live()) return null;
      const dueAt = (draft: FoodDraft) => draft.state === 'queued' ? 0 : draft.nextRetryAt ?? 0;
      const now = deps.now();
      const next = waiting.find((draft) => dueAt(draft) <= now);
      if (!next) return Math.min(...waiting.map(dueAt)) - now;
      // A draft that wouldn't start has moved on; whatever moved it back wakes the queue.
      if (!await run(next.id)) skipped.add(next.id);
    }
    return null;
  }

  async function run(draftId: string): Promise<boolean> {
    const controller = new AbortController();
    // Set before the first await, so an abort between the commit of `started` and our next step still lands.
    current = { draftId, controller };
    try {
      // The committed draft, not the listed one: its revision is the one the request is built from.
      const draft = await deps.apply(draftId, { type: 'started' });
      if (!draft) return false;
      await recognize(draft, controller.signal);
      return true;
    } catch (error) {
      recovery = null;
      throw error;
    } finally {
      current = null;
    }
  }

  async function recognize(draft: FoodDraft, signal: AbortSignal): Promise<void> {
    const { id, revision } = draft;
    // Checked after every await. The token stays aborted even if the app is back in the foreground by now.
    const ended = () => signal.aborted || !live();
    const interrupt = () => deps.apply(id, { type: 'interrupted' });
    const fail = (code: ProxyErrorCode) => deps.apply(id, { type: 'failed', revision, code, now: deps.now() });

    if (ended()) { await interrupt(); return; }
    let request: RecognitionRequest | null | undefined;
    try {
      await deps.beforeSend(draft);
      if (!ended()) request = await deps.request(draft);
    } catch { /* Left undefined: without the safety check and a readable capture, nothing is sent. */ }
    if (ended()) { await interrupt(); return; }
    if (request === undefined) { await fail('invalidRequest'); return; }
    if (request === null) { await deps.apply(id, { type: 'nothingRecognized', revision }); return; }
    const granted = await deps.consentGranted();
    if (ended()) { await interrupt(); return; }
    if (!granted) { await deps.apply(id, { type: 'consentMissing' }); return; }

    const sentAt = deps.now();
    const result = await attemptRecognition({ service: deps.recognition, request, signal, setTimer: deps.setTimer });
    if (ended() || result.kind === 'aborted') { await interrupt(); return; }
    const waitedMs = Math.max(0, Math.round(deps.now() - sentAt));
    if (result.kind === 'failed') {
      if (result.cutOff) deps.recordMetric('recognition_timeout', waitedMs);
      else if (!unmeasured.has(result.code)) deps.recordMetric('recognition_failed', waitedMs);
      if (result.code === 'consentRequired') refused.add(id);
      // A cancellation we didn't ask for backs off like any provider failure instead of being resent at once.
      await fail(result.code === 'cancelled' ? 'upstream' : result.code);
      return;
    }
    deps.recordMetric('recognition_wait', waitedMs);
    if (result.response.outcome === 'nothingRecognized') { await deps.apply(id, { type: 'nothingRecognized', revision }); return; }
    try {
      await deps.apply(id, { type: 'recognized', revision }, result.response, waitedMs);
    } catch {
      // The result couldn't be stored: wait the long backoff rather than pay for the same answer again.
      await fail('invalidOutput');
    }
  }

  return {
    start() {
      if (starting) return starting;
      running = true;
      starting = track(recover().catch(() => undefined).then(wake));
      return starting;
    },
    async stop() {
      running = false;
      starting = null;
      recovery = null;
      clearTimer();
      current?.controller.abort();
      await Promise.all([...tasks]);
    },
    wake,
    setForeground(active) {
      if (active === foreground) return;
      foreground = active;
      if (active) {
        resetBackoff = true;
        refused.clear();
        nudge();
      } else {
        clearTimer();
        current?.controller.abort();
      }
    },
    setOnline(value) {
      if (value && !online) resetBackoff = true;
      online = value;
      if (value) nudge();
    },
    async consentChanged(granted) {
      if (!granted) current?.controller.abort();
      if (!running) return;
      refused.clear();
      await track((async () => {
        try { await reconcileConsent(await deps.pending(), granted); } catch { /* The next pass reconciles again. */ }
        // A pass that read the old consent may have moved drafts meanwhile; one more pass settles them.
        nudge();
      })());
    },
    abort(draftId) {
      if (current?.draftId === draftId) current.controller.abort();
    },
  };
}
