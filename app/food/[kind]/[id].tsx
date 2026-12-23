import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ConsentSheet } from '@/components/organisms/ConsentSheet';
import { FoodReviewTemplate } from '@/components/templates/FoodReviewTemplate';
import { useConsent } from '@/features/consent';
import { useFoodReview } from '@/features/food';

/** S9 for a draft (`/food/draft/…`) or a confirmed entry (`/food/entry/…`). `ask` opens the consent sheet once. */
export default function FoodReviewRoute() {
  const router = useRouter();
  const { kind, id, ask } = useLocalSearchParams<{ kind: string; id: string; ask?: string }>();
  const review = useFoodReview(kind === 'entry' ? 'entry' : 'draft', id);
  const consent = useConsent('foodRecognition');
  const [sheet, setSheet] = useState<'ask' | 'about' | null>(ask === '1' ? 'ask' : null);
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/fuel'); };
  // Leaves only after the commit; the undo toast waits on the tabs (UX-12).
  const finish = async (commit: () => Promise<boolean>) => { if (await commit()) leave(); };
  return <>
    <FoodReviewTemplate model={review.model} actions={review.actions} confirming={review.closing} errorText={review.errorText}
      onConfirm={() => { void finish(review.confirm); }} onDone={leave}
      onDiscard={() => { void finish(review.discard); }} onDelete={() => { void finish(review.deleteEntry); }}
      onEnableRecognition={() => setSheet('ask')} onAboutAi={() => setSheet('about')} />
    {sheet && <ConsentSheet model={consent} mode={sheet} onClose={() => setSheet(null)} />}
  </>;
}
