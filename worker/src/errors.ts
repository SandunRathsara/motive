import type { workerErrorCodes } from '../../lib/contracts/ai-proxy';

export type WorkerErrorCode = typeof workerErrorCodes[number];

const statuses: Record<WorkerErrorCode, number> = {
  invalidRequest: 400, unauthorized: 401, clockSkew: 401, payloadTooLarge: 413, refusal: 422, capReached: 429,
  upstream: 502, invalidOutput: 502, fdcUnavailable: 502, disabled: 503, timeout: 504,
};

/** The only failure a caller sees. It never carries a provider message, a body or a header (AI-1). */
export class WorkerError extends Error {
  constructor(readonly code: WorkerErrorCode, readonly serverTimeMs?: number) { super(code); this.name = 'WorkerError'; }
  get status(): number { return statuses[this.code]; }
}
