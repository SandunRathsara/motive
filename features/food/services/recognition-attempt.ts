import { ProxyError, recognitionResponseSchema, type ProxyErrorCode, type RecognitionRequest, type RecognitionResponse, type RecognitionService } from '@/lib/contracts/ai-proxy';

/** FOOD-7: an attempt ends after 45 s overall. */
export const attemptTimeoutMs = 45_000;
/** Runs `work` once after `ms`; returns cancel. */
export type SetTimer = (work: () => void, ms: number) => () => void;
export const systemTimer: SetTimer = (work, ms) => {
  const timer = setTimeout(work, ms);
  return () => clearTimeout(timer);
};
export type AttemptResult =
  | { kind: 'response'; response: RecognitionResponse }
  /** `cutOff` marks our own 45 s limit, as opposed to a timeout the Worker reported. */
  | { kind: 'failed'; code: ProxyErrorCode; cutOff?: true }
  | { kind: 'aborted' };

/** One send. Never rejects, and settles on abort or timeout even when the adapter ignores both. */
export function attemptRecognition({ service, request, signal, timeoutMs = attemptTimeoutMs, setTimer = systemTimer }: {
  service: RecognitionService; request: RecognitionRequest; signal: AbortSignal; timeoutMs?: number; setTimer?: SetTimer;
}): Promise<AttemptResult> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve({ kind: 'aborted' }); return; }
    const controller = new AbortController();
    // Only the first call counts, so each stop settles the result before it tells the adapter.
    const finish = (result: AttemptResult) => {
      cancelTimer();
      signal.removeEventListener('abort', onAbort);
      resolve(result);
    };
    const onAbort = () => { finish({ kind: 'aborted' }); controller.abort(); };
    const cancelTimer = setTimer(() => { finish({ kind: 'failed', code: 'timeout', cutOff: true }); controller.abort(); }, timeoutMs);
    signal.addEventListener('abort', onAbort);
    // Calls the service synchronously: nothing can change between the caller's last check and the send.
    (async () => service.recognize(request, { signal: controller.signal }))().then(
      (value) => {
        const parsed = recognitionResponseSchema.safeParse(value);
        finish(parsed.success ? { kind: 'response', response: parsed.data } : { kind: 'failed', code: 'invalidOutput' });
      },
      (error: unknown) => finish({ kind: 'failed', code: error instanceof ProxyError ? error.code : 'upstream' }),
    );
  });
}
