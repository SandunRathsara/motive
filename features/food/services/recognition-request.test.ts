import { recognitionRequestSchema, type RecognitionRequest } from '@/lib/contracts/ai-proxy';
import { initialProgress } from '../food.machine';
import type { FoodDraft } from '../food.schemas';
import { buildRecognitionRequest } from './recognition-request';

const draft = (changes: Partial<FoodDraft>): FoodDraft => ({
  ...initialProgress, id: 'draft', captureType: 'photo', text: null, describedText: null, photoRef: 'draft.jpg', capturedAt: 1, mealTime: 1,
  day: '2026-11-08', mealSlot: 'lunch', mealSlotEdited: false, warningSign: null, escalationId: null, textChecked: true,
  activeInputMs: 0, corrections: 0, resumed: false, ...changes,
});
const imageBase64 = 'AAAA';
const sentence = { captureType: 'sentence' as const, photoRef: null };

test.each<[string, Partial<FoodDraft>, string | null, RecognitionRequest | null]>([
  ['a photo', {}, imageBase64, { mode: 'photo', imageBase64 }],
  ['a captioned photo', { text: ' half left ' }, imageBase64, { mode: 'photo', imageBase64, caption: 'half left' }],
  ['a sentence', { ...sentence, text: 'two eggs' }, null, { mode: 'sentence', text: 'two eggs' }],
  ['a described photo', { text: 'lunch', describedText: 'rice and dal' }, imageBase64,
    { mode: 'describe', text: 'rice and dal', original: { type: 'photo', imageBase64, caption: 'lunch' } }],
  ['a described sentence', { ...sentence, text: 'the usual', describedText: 'rice and dal' }, null,
    { mode: 'describe', text: 'rice and dal', original: { type: 'sentence', text: 'the usual' } }],
  ['a missing photo with a caption', { text: 'rice and dal' }, null, { mode: 'sentence', text: 'rice and dal' }],
  ['a missing photo with a description', { describedText: 'rice and dal' }, null, { mode: 'sentence', text: 'rice and dal' }],
  ['a missing photo with both', { text: 'lunch', describedText: 'rice' }, null, { mode: 'describe', text: 'rice', original: { type: 'sentence', text: 'lunch' } }],
  ['a missing photo with no text', {}, null, null],
  ['blank text', { ...sentence, text: '  ' }, null, null],
])('%s', async (_name, changes, photo, expected) => {
  const readPhoto = jest.fn(async () => photo);
  const request = await buildRecognitionRequest(draft(changes), readPhoto);
  expect(request).toEqual(expected);
  if (request) expect(recognitionRequestSchema.safeParse(request).success).toBe(true);
  expect(readPhoto).toHaveBeenCalledTimes(changes.photoRef === null ? 0 : 1);
});
