import { z } from 'zod';
import { proxyLimits } from '../../../lib/contracts/ai-proxy';
import { parsedAnswer, postJson, refused, unusable } from './http';
import type { ProviderAdapter } from './types';

const tokens = z.number().int().nonnegative();
const responseSchema = z.object({
  stop_reason: z.string().nullable(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  usage: z.object({
    input_tokens: tokens, output_tokens: tokens,
    cache_creation_input_tokens: tokens.nullish(), cache_read_input_tokens: tokens.nullish(),
  }).optional(),
});

/**
 * Messages API, checked against platform.claude.com on 23 December 2026. Nothing asks Anthropic to keep state:
 * no files, threads, tools or prompt caching. Why this model: worker/README.md, "Models and prices".
 */
export const anthropic: ProviderAdapter = {
  model: 'claude-sonnet-5-5',
  // Images are capped at 4,784 visual tokens on Claude 4.7 and later.
  pricing: { input: 2, output: 10, maxImageTokens: 4_784 },
  async call(request, apiKey, signal) {
    const result = await postJson('https://api.anthropic.com/v1/messages', { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' }, {
      model: anthropic.model,
      max_tokens: proxyLimits.outputTokens,
      // Thinking counts toward max_tokens, so it is off: 600 tokens have to hold the whole answer.
      thinking: { type: 'between_tools' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: request.schema } },
      system: request.system,
      messages: [{
        role: 'user',
        content: [
          ...(request.imageBase64 ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: request.imageBase64 } }] : []),
          { type: 'text', text: request.text },
        ],
      }],
    }, signal);
    if ('outcome' in result) return result.outcome;
    const parsed = responseSchema.safeParse(result.payload);
    if (!parsed.success) return unusable(null);
    const { stop_reason, content, usage } = parsed.data;
    const billed = usage ? {
      inputTokens: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
    } : null;
    if (stop_reason === 'refusal') return refused(billed);
    // max_tokens and schema_enforcement_failed answers may not match the schema.
    if (stop_reason !== 'end_turn') return unusable(billed);
    return parsedAnswer(content.map((block) => block.type === 'text' ? block.text ?? '' : '').join(''), billed);
  },
};
