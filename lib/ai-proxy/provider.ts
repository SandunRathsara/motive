/** The two uses AI-1 allows, each behind its own consent. */
export type ProxyUse = 'foodRecognition' | 'aiCoach';
/** Adding a provider here forces its retention terms into `features/consent/consent.terms.ts`. */
export type AiProvider = 'Anthropic';

/**
 * The model provider recorded by the AI-1 amendment of 23 December 2026. This is the one switch: set to null,
 * every recognition and coaching send fails with `notConfigured` and no consent can be granted. The Worker owns
 * the model, prompts and API key; the app only names the provider the owner agrees to.
 */
export const aiProvider = 'Anthropic' as AiProvider | null;
