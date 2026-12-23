import type { Pricing, Usage } from '../cost';

/** One structured-output call: a prompt, text or an image, and the JSON schema the answer must follow. */
export interface StructuredRequest {
  /** Names the schema for the provider. Never carries user content. */
  name: string;
  system: string;
  text: string;
  imageBase64?: string;
  schema: object;
}

export type FailureKind = 'timeout' | 'refusal' | 'rateLimit' | 'upstream' | 'invalidOutput';

/** `usage: null` means the provider may have billed an unknown amount, so the whole reservation stands. */
export type ProviderOutcome =
  | { ok: true; json: unknown; usage: Usage | null }
  | { ok: false; kind: FailureKind; retryable: boolean; usage: Usage | null };

export interface ProviderAdapter {
  /** Pinned: a request always names this exact model. */
  model: string;
  pricing: Pricing;
  call(request: StructuredRequest, apiKey: string, signal: AbortSignal): Promise<ProviderOutcome>;
}
