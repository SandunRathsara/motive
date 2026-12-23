import { z } from 'zod';
import { proxyLimits } from '../../../lib/contracts/ai-proxy';
import { parsedAnswer, postJson, refused, unusable } from './http';
import type { ProviderAdapter } from './types';

const tokens = z.number().int().nonnegative();
const responseSchema = z.object({
  status: z.string(),
  incomplete_details: z.object({ reason: z.string().optional() }).nullish(),
  output: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() })).nullish(),
  })),
  usage: z.object({ input_tokens: tokens, output_tokens: tokens }).nullish(),
});

/**
 * Responses API, checked against developers.openai.com on 23 December 2026. `store: false` keeps no response, and
 * explicit cache mode without a breakpoint writes no prompt cache.
 */
export const openai: ProviderAdapter = {
  model: 'gpt-6.1-terra',
  // `detail: high` allows 2,500 patches at a 1.2 multiplier; the rest is margin, as this model isn't in the sizing table.
  pricing: { input: 1, output: 5, maxImageTokens: 5_000 },
  async call(request, apiKey, signal) {
    const result = await postJson('https://api.openai.com/v1/responses', { authorization: `Bearer ${apiKey}` }, {
      model: openai.model,
      store: false,
      prompt_cache_options: { mode: 'explicit' },
      // Standard prices, whatever the project's default tier is.
      service_tier: 'default',
      // Reasoning counts toward the output limit, so it is off: 600 tokens have to hold the whole answer.
      reasoning: { effort: 'none' },
      max_output_tokens: proxyLimits.outputTokens,
      input: [
        { role: 'developer', content: [{ type: 'input_text', text: request.system }] },
        {
          role: 'user',
          content: [
            ...(request.imageBase64 ? [{ type: 'input_image', image_url: `data:image/jpeg;base64,${request.imageBase64}`, detail: 'high' }] : []),
            { type: 'input_text', text: request.text },
          ],
        },
      ],
      text: { format: { type: 'json_schema', name: request.name, strict: true, schema: request.schema } },
    }, signal);
    if ('outcome' in result) return result.outcome;
    const parsed = responseSchema.safeParse(result.payload);
    if (!parsed.success) return unusable(null);
    const { status, incomplete_details, output, usage } = parsed.data;
    const billed = usage ? { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens } : null;
    const parts = output.flatMap((item) => item.type === 'message' ? item.content ?? [] : []);
    if (parts.some((part) => part.type === 'refusal') || incomplete_details?.reason === 'content_filter') return refused(billed);
    if (status !== 'completed') return unusable(billed);
    return parsedAnswer(parts.map((part) => part.type === 'output_text' ? part.text ?? '' : '').join(''), billed);
  },
};
