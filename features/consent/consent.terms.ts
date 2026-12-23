import { aiProvider, type AiProvider } from '@/lib/ai-proxy/provider';
import type { ConsentKind } from './consent.schemas';

/** Copy and identity of the current AI-1 provider terms. A null `provider` means none is configured, so nothing can be granted. */
export interface ConsentTerms { provider: string | null; termsVersion: string; dataSent: string; retention: string; withoutIt: string }

const motiveKeepsNone = 'Motive can’t recall it. Motive’s server keeps none of your health or chat content.';
/**
 * What each provider's own pages say, as checked on the version date; TECH_STACK §6 AI-1 cites them.
 * Change `version` with the text: it is part of every terms version.
 */
const retention: Record<AiProvider | 'none', { version: string; copy: string }> = {
  Anthropic: {
    version: '2026-12-23',
    copy: `Data already sent to Anthropic for coaching or food recognition is deleted by them within 30 days. If it is flagged under their usage policy, they keep it for up to 2 years and its safety scores for up to 7, and the law may require longer. By default they don’t train models on it. ${motiveKeepsNone}`,
  },
  none: {
    version: '0',
    copy: `Data already sent to the AI provider for coaching or food recognition is kept under their terms. ${motiveKeepsNone}`,
  },
};

/** Must name everything `RecognitionRequest` and `CoachingRequest` carry. Bump `dataVersion` when what is sent, or what is said about it, changes. */
const uses: Record<ConsentKind, { dataVersion: number; dataSent: string; withoutIt: string }> = {
  foodRecognition: {
    dataVersion: 2,
    dataSent: 'The meal you capture: one photo with its caption, or your sentence, and any sentence you add later. When you clarify an item, its name, preparation and portion go with your words. Photos are shrunk first, without their location or camera details. Only plain food names are looked up in USDA FoodData Central.',
    withoutIt: 'Meals are still saved as drafts. They stay pending, and don’t count toward your day, until you turn recognition on.',
  },
  aiCoach: {
    dataVersion: 3,
    dataSent: 'Your question and up to 6 earlier messages from the thread; 28 days of daily figures for weight, sleep, HRV, resting heart rate, food and training, with weight trend and usual ranges; food items, and sets with their exercise and session names, from the last 7 days or that the answer cites; how many sessions and sets couldn’t be read; your Goal and its rate, targets, weekly sessions and age in years; your estimated energy expenditure, how closely you followed your targets and your last weekly review; and the plan change you ask about with its evidence. Never photos, your name, app or device names, or raw Apple Health samples.',
    withoutIt: 'Coach still explains plan changes with Motive’s own rules, on this iPhone and offline.',
  },
};

/** The version names the provider, its retention terms and the data categories, so changing any of them re-asks (DATA-5). */
export function termsFor(kind: ConsentKind, provider: AiProvider | null): ConsentTerms {
  const { version, copy } = retention[provider ?? 'none'];
  const { dataVersion, dataSent, withoutIt } = uses[kind];
  return { provider, termsVersion: `${provider ?? 'none'}/retention-${version}/data-${dataVersion}`, dataSent, retention: copy, withoutIt };
}
export const consentTerms = (kind: ConsentKind): ConsentTerms => termsFor(kind, aiProvider);
/** Also shown by delete-all. */
export const aiRetentionNotice = retention[aiProvider ?? 'none'].copy;
