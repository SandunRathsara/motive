import { ProxyError, type CoachingService } from '@/lib/contracts/ai-proxy';
import type { TextWarningSignId } from '@/lib/contracts/warning-signs';
import type { ConsentStatus } from '@/features/consent';
import type { EscalationCardViewModel, TextCheckResult } from '@/features/safety';
import { assembleRequest, buildTurns, type CoachSnapshot } from '../coach.context';
import { fallbackReasonText } from '../coach.fallback';
import { fallbackReasonByProxyCode, neverLeftDevice, neverReachedModel } from '../coach.errors';
import { maxQuestionLength, type CoachMessage, type CoachMessageOf, type FallbackReason, type SendState } from '../coach.schemas';
import type { BlockedReason } from '../coach.types';
import { validateResponse, type ValidatedResponse } from '../coach.validator';
import type { CoachRepository } from './coach-repository';

/** D4: the whole request, shorter than the Worker's 30 s plus one retry. */
export const coachDeadlineMs = 45_000;

export type Interruption = 'background' | 'revoked';
type StopReason = Interruption | 'deadline' | 'escalated' | 'erased';
type SentContext = { body: string; at: number } | null;

export interface CoachServiceDependencies {
  repository: CoachRepository;
  transaction<T>(work: (repository: CoachRepository) => Promise<T>): Promise<T>;
  coaching: CoachingService;
  /** Slice 8's on-device matcher: always first, offline and without consent (SAFE-3). */
  checkText(text: string): Promise<TextCheckResult>;
  recordModelEscalation(sign: TextWarningSignId): Promise<{ escalationId: string | null; card: EscalationCardViewModel }>;
  escalationCard(sign: TextWarningSignId): EscalationCardViewModel;
  markOverridden(escalationId: string): Promise<void>;
  consentStatus(): Promise<ConsentStatus>;
  isOnline(): Promise<boolean>;
  readSnapshot(now: number, planChangeNumber: number | null): Promise<CoachSnapshot>;
  lastContext: { get(): SentContext; hold(sent: SentContext): void; clear(): void };
  /** Backgrounding and consent revocation; returns unsubscribe. */
  watchInterruptions(notify: (reason: Interruption) => void): () => void;
  onChanged(): void;
  now(): number;
  newId(): string;
  deadlineMs?: number;
}

export type SendResult =
  | { status: 'answered' | 'fallback' | 'stopped' }
  /** `saved: false` still shows the card: a failed write must never hide it. */
  | { status: 'escalated'; card: EscalationCardViewModel; saved: boolean }
  | { status: 'blocked'; reason: BlockedReason };
export interface SendInput {
  /** Chosen by the caller, so a new thread keeps one id; its row is created with its first message. */
  threadId: string;
  planChangeNumber: number | null;
  text: string;
  /** The question is in the record (DATA-2): the composer may clear. */
  onCommitted?: () => void;
}

type Question = Pick<CoachMessageOf<'owner'>, 'id' | 'threadId' | 'text'>;
interface Flight { threadId: string; stopped: StopReason | null; signal: AbortSignal; stop(reason: StopReason): void; race<T>(work: Promise<T>): Promise<T> }

function createFlight(threadId: string): Flight {
  const controller = new AbortController();
  let reject: ((error: Error) => void) | null = null;
  const flight: Flight = {
    threadId, stopped: null, signal: controller.signal,
    stop(reason) {
      if (flight.stopped) return;
      flight.stopped = reason;
      controller.abort();
      reject?.(new ProxyError('cancelled'));
    },
    // The adapter may ignore the signal; its late answer is dropped either way.
    race: (work) => new Promise((resolve, fail) => {
      reject = fail;
      work.then(resolve, fail);
      if (flight.stopped) fail(new ProxyError('cancelled'));
    }),
  };
  return flight;
}

const blocked = (reason: BlockedReason): SendResult => ({ status: 'blocked', reason });

/**
 * Order is the safety contract: phrase matcher, consent, connectivity, local commit, then the network (SAFE-3, COACH-3,
 * COACH-6, DATA-2). The service can only read and explain; nothing here can touch the plan (COACH-1).
 */
export function createCoachService(deps: CoachServiceDependencies) {
  let flight: Flight | null = null;
  let running: Promise<SendResult> | null = null;
  let unwatch: (() => void) | null = null;
  /** A stop that lands before the request exists; `ask` applies it. */
  let interrupted: StopReason | null = null;

  const watch = () => {
    unwatch ??= deps.watchInterruptions((reason) => {
      if (reason === 'revoked') deps.lastContext.clear();
      interrupted = reason;
      flight?.stop(reason);
    });
  };
  const gate = async (): Promise<BlockedReason | null> => {
    if (await deps.consentStatus() !== 'granted') return 'consentRequired';
    return await deps.isOnline() ? null : 'offline';
  };
  /** One request at a time across every thread. */
  const exclusively = (work: () => Promise<SendResult>): Promise<SendResult> => {
    if (running) return Promise.resolve(blocked('busy'));
    // Watching starts before the consent check, so a revocation can't slip in between.
    watch();
    interrupted = null;
    const run = work().catch(() => blocked('notSaved')).finally(() => { running = null; });
    running = run;
    return run;
  };
  const openThread = async (repository: CoachRepository, input: SendInput): Promise<boolean> => {
    const thread = await repository.getThread(input.threadId);
    if (thread) return thread.closedAt === null;
    await repository.insertThread({
      id: input.threadId, createdAt: deps.now(), planChangeNumber: input.planChangeNumber, closedAt: null, closedByEscalation: false,
    });
    return true;
  };

  async function commitMatched(input: SendInput, text: string, match: Extract<TextCheckResult, { status: 'matched' }>): Promise<SendResult> {
    // The card must be the thread's last item, so an answer still on its way is dropped.
    if (flight?.threadId === input.threadId) flight.stop('escalated');
    let saved = true;
    try {
      await deps.transaction(async (repository) => {
        // A closed thread keeps the card it already ends with; this one is still shown, unsaved.
        if (!await openThread(repository, input)) throw new Error('threadClosed');
        const createdAt = deps.now();
        await repository.appendMessage({ kind: 'owner', id: deps.newId(), threadId: input.threadId, text, createdAt, sendState: 'notSentMatched' });
        await repository.appendMessage({
          kind: 'escalation', id: deps.newId(), threadId: input.threadId, text: match.card.text, createdAt,
          sign: match.sign, source: 'chatMatcher', escalationId: match.escalationId, overridden: false,
        });
        await repository.setClosedByEscalation(input.threadId, createdAt);
      });
      input.onCommitted?.();
    } catch { saved = false; }
    deps.onChanged();
    return { status: 'escalated', card: match.card, saved };
  }

  /** The question is already committed as `sending`. */
  async function ask(question: Question, planChangeNumber: number | null): Promise<SendResult> {
    const current = createFlight(question.threadId);
    flight = current;
    if (interrupted) current.stop(interrupted);
    const timer = setTimeout(() => current.stop('deadline'), deps.deadlineMs ?? coachDeadlineMs);
    let handedOver = false;
    let sendState: SendState = 'sent';
    let outcome: ValidatedResponse | { kind: 'fallback'; reason: FallbackReason };
    try {
      try {
        // Asked again now that a revocation would stop this request: one may have landed while the question was being saved.
        if (await current.race(deps.consentStatus()) !== 'granted') throw new ProxyError('consentRequired');
        const now = deps.now();
        const prepared = await current.race((async () => {
          const messages = await deps.repository.listMessages(question.threadId);
          const { turns, cited } = buildTurns(messages.rows, question.id);
          return assembleRequest({ snapshot: await deps.readSnapshot(now, planChangeNumber), question: question.text, turns, cited });
        })()).catch((error: unknown) => {
          if (current.stopped) throw error;
          return { ok: false as const, reason: 'recordUnreadable' as const };
        });
        if (!prepared.ok) {
          sendState = 'notSentFailed';
          outcome = { kind: 'fallback', reason: prepared.reason };
        } else {
          // A revocation can land between that await and this line; it has already cleared the holder.
          if (current.stopped) throw new ProxyError('cancelled');
          const previous = deps.lastContext.get(), sent = { body: prepared.body, at: now };
          deps.lastContext.hold(sent);
          handedOver = true;
          try {
            outcome = validateResponse(await current.race(deps.coaching.ask(prepared.body, { signal: current.signal })), { context: prepared.request.context, refs: prepared.refs });
          } catch (error) {
            // Refused on the device: nothing was sent. Skipped when a revocation has already cleared the holder.
            if (error instanceof ProxyError && neverLeftDevice.has(error.code) && deps.lastContext.get() === sent) deps.lastContext.hold(previous);
            throw error;
          }
        }
      } catch (error) {
        const code = error instanceof ProxyError ? error.code : 'upstream';
        if (!handedOver || (!current.stopped && neverReachedModel.has(code))) sendState = 'notSentFailed';
        outcome = { kind: 'fallback', reason: current.stopped === 'deadline' ? 'timeout' : fallbackReasonByProxyCode[current.stopped ? 'cancelled' : code] };
      }
      if (outcome.kind === 'escalation') return await commitModelEscalation(current, question, outcome.sign);
      return await commitOutcome(current, question, sendState, outcome);
    } finally {
      clearTimeout(timer);
      if (flight === current) flight = null;
    }
  }

  async function commitOutcome(
    current: Flight, question: Question, sendState: SendState, outcome: Extract<ValidatedResponse, { kind: 'answer' }> | { kind: 'fallback'; reason: FallbackReason },
  ): Promise<SendResult> {
    if (current.stopped === 'erased') return { status: 'stopped' };
    const message = { id: deps.newId(), threadId: question.threadId, createdAt: deps.now() };
    await deps.transaction(async (repository) => {
      await repository.setSendState(question.id, sendState);
      // A thread a Warning Sign has closed already ends with its card.
      if ((await repository.getThread(question.threadId))?.closedAt !== null) return;
      if (outcome.kind === 'answer') {
        await repository.appendMessage({ ...message, kind: 'answer', text: outcome.text, citations: outcome.citations, insufficientData: outcome.insufficientData });
      } else {
        await repository.appendMessage({ ...message, kind: 'fallback', text: fallbackReasonText[outcome.reason], reason: outcome.reason });
      }
    });
    deps.onChanged();
    return { status: current.stopped && current.stopped !== 'deadline' ? 'stopped' : outcome.kind === 'answer' ? 'answered' : 'fallback' };
  }

  /** The model's answer is discarded; the fixed card shows whatever fails to save (SAFE-3). */
  async function commitModelEscalation(current: Flight, question: Question, sign: TextWarningSignId): Promise<SendResult> {
    const recorded = await deps.recordModelEscalation(sign).catch(() => ({ escalationId: null, card: deps.escalationCard(sign) }));
    if (current.stopped === 'erased') return { status: 'stopped' };
    let saved = true;
    try {
      await deps.transaction(async (repository) => {
        const createdAt = deps.now();
        await repository.setSendState(question.id, 'sent');
        if ((await repository.getThread(question.threadId))?.closedAt !== null) return;
        await repository.appendMessage({
          kind: 'escalation', id: deps.newId(), threadId: question.threadId, text: recorded.card.text, createdAt,
          sign, source: 'chatModel', escalationId: recorded.escalationId, overridden: false,
        });
        await repository.setClosedByEscalation(question.threadId, createdAt);
      });
    } catch { saved = false; }
    deps.onChanged();
    return { status: 'escalated', card: recorded.card, saved };
  }

  return {
    async send(input: SendInput): Promise<SendResult> {
      const text = input.text.trim();
      if (!text || text.length > maxQuestionLength) return blocked('empty');
      let check: TextCheckResult;
      try { check = await deps.checkText(text); } catch { return blocked('safetyCheckFailed'); }
      if (check.status === 'matched') return commitMatched(input, text, check);
      return exclusively(async () => {
        const reason = await gate();
        if (reason) return blocked(reason);
        const question = { kind: 'owner' as const, id: deps.newId(), threadId: input.threadId, text, createdAt: deps.now(), sendState: 'sending' as const };
        const anchor = await deps.transaction(async (repository) => {
          if (!await openThread(repository, input)) return null;
          await repository.appendMessage(question);
          return { planChangeNumber: (await repository.getThread(input.threadId))?.planChangeNumber ?? null };
        });
        if (!anchor) return blocked('closed');
        input.onCommitted?.();
        deps.onChanged();
        return ask(question, anchor.planChangeNumber);
      });
    },

    /** "That's not what I meant": records the override, reopens the thread and sends; the model's check still applies (SAFE-4, D6). */
    override: (cardId: string, onCommitted?: () => void): Promise<SendResult> => exclusively(async () => {
      const card = await deps.repository.getMessage(cardId);
      if (card?.kind !== 'escalation' || card.overridden) return blocked('closed');
      const thread = await deps.repository.getThread(card.threadId);
      const messages: readonly CoachMessage[] = (await deps.repository.listMessages(card.threadId)).rows;
      const question = messages.filter((message): message is CoachMessageOf<'owner'> => message.kind === 'owner').at(-1);
      if (!thread?.closedByEscalation || messages.at(-1)?.id !== cardId || !question) return blocked('closed');
      const reason = await gate();
      if (reason) return blocked(reason);
      // The safety record first: a message must never go out as "matched, not overridden" (SAFE-8).
      if (card.escalationId) await deps.markOverridden(card.escalationId);
      await deps.transaction(async (repository) => {
        await repository.markOverridden(cardId);
        await repository.setClosedByEscalation(thread.id, null);
        await repository.setSendState(question.id, 'sending');
      });
      onCommitted?.();
      deps.onChanged();
      return ask(question, thread.planChangeNumber);
    }),

    /** Delete-all: stops the request and waits until nothing more can be written, then drops the watcher. */
    async shutDown(): Promise<void> {
      interrupted = 'erased';
      flight?.stop('erased');
      await running;
      unwatch?.();
      unwatch = null;
    },
    isIdle: () => running === null && flight === null && unwatch === null,
  };
}
export type CoachService = ReturnType<typeof createCoachService>;
