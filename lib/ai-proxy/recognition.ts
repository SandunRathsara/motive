import {
  ProxyError, proxyLimits, proxyPaths, recognitionRequestSchema, recognitionResponseSchema,
  type RecognitionRequest, type RecognitionService,
} from '@/lib/contracts/ai-proxy';
import type { ProxyTransport } from './transport';

/** FOOD-2: one attempt ends after 45 s overall. */
export const recognitionTimeoutMs = 45_000;

const imageOf = (request: RecognitionRequest): string | null => {
  if (request.mode === 'photo') return request.imageBase64;
  return request.mode === 'describe' && request.original.type === 'photo' ? request.original.imageBase64 : null;
};
const decodedBytes = (base64: string) => base64.length / 4 * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);

export function createProxyRecognitionService(transport: Pick<ProxyTransport, 'send'>): RecognitionService {
  return {
    async recognize(input, { signal } = {}) {
      const request = recognitionRequestSchema.safeParse(input);
      if (!request.success) throw new ProxyError('invalidRequest');
      const image = imageOf(request.data);
      if (image && decodedBytes(image) > proxyLimits.imageBytes) throw new ProxyError('payloadTooLarge');
      const response = recognitionResponseSchema.safeParse(await transport.send({
        use: 'foodRecognition', path: proxyPaths.recognition, body: JSON.stringify(request.data),
        maxBytes: image ? proxyLimits.imageBodyBytes : proxyLimits.textBodyBytes, timeoutMs: recognitionTimeoutMs, signal,
      }));
      if (!response.success) throw new ProxyError('invalidOutput');
      // A clarification re-recognizes one item, so more than one is not an answer to it.
      if (request.data.mode === 'clarification' && response.data.items.length > 1) throw new ProxyError('invalidOutput');
      return response.data;
    },
  };
}
