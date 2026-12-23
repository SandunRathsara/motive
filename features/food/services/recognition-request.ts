import type { RecognitionRequest } from '@/lib/contracts/ai-proxy';
import type { FoodDraft } from '../food.schemas';

const clean = (text: string | null): string | null => text?.trim() || null;

/** What a draft sends: only its photo and its own text (AI-1). Null when there is nothing to send. */
export async function buildRecognitionRequest(
  draft: FoodDraft, readPhoto: (ref: string) => Promise<string | null>,
): Promise<RecognitionRequest | null> {
  const text = clean(draft.text);
  const described = clean(draft.describedText);
  const imageBase64 = draft.photoRef === null ? null : await readPhoto(draft.photoRef);
  if (imageBase64) {
    const photo = { imageBase64, ...(text ? { caption: text } : {}) };
    return described ? { mode: 'describe', text: described, original: { type: 'photo', ...photo } } : { mode: 'photo', ...photo };
  }
  // A sentence, or a photo whose file is gone: the text still says what was eaten.
  if (text && described) return { mode: 'describe', text: described, original: { type: 'sentence', text } };
  const only = described ?? text;
  return only ? { mode: 'sentence', text: only } : null;
}
