import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { consentStatus, type ConsentStatus } from '@/features/consent';
import type { FoodCaptureActions, FoodCaptureViewModel } from '../food.types';
import { foodErrorText } from '../food.view-models';
import { foodService } from '../services/food';
import { photos } from '../services/photos';
import { useActiveTimer } from './useActiveTimer';

/** Changed terms are asked about again even with drafts waiting (DATA-5), but only once per launch. */
let askedAboutNewTerms = false;
function askAboutNewTerms(): boolean {
  const ask = !askedAboutNewTerms;
  askedAboutNewTerms = true;
  return ask;
}

interface SavedPhoto { draftId: string; photoUri: string | null }
const readConsent = async (): Promise<ConsentStatus> => { try { return await consentStatus('foodRecognition'); } catch { return 'notAsked'; } };

/** Sends a saved photo whose Send was never tapped. Launch recovery picks it up if this fails. */
function sendUnsent(unsent: { current: string | null }, activeInputMs: number): void {
  const draftId = unsent.current;
  if (!draftId) return;
  unsent.current = null;
  void readConsent().then((status) => foodService.submitPhoto(draftId, { caption: '', activeInputMs, consent: status === 'granted' })).catch(() => undefined);
}

/**
 * S8. A photo is saved as a draft the moment it is picked, before its caption (FOOD-2 save first); a sentence is
 * saved on Send. `onSent` says whether to ask for consent now: for the first draft that needs it, or once for new terms.
 */
export function useFoodCapture({ onSent, onDiscarded }: {
  onSent: (draftId: string, askConsent: boolean) => void;
  onDiscarded: () => void;
}): { model: FoodCaptureViewModel; actions: FoodCaptureActions } {
  const [step, setStep] = useState<FoodCaptureViewModel['step']>('choose');
  const [saved, setSaved] = useState<SavedPhoto | null>(null);
  const { setActive, elapsed, reset } = useActiveTimer();
  const unsent = useRef<string | null>(null);
  const left = useRef(false);

  const finish = async (send: (input: { activeInputMs: number; consent: boolean }) => Promise<{ id: string }>) => {
    setActive(false);
    const status = await readConsent();
    const draft = await send({ activeInputMs: elapsed(), consent: status === 'granted' });
    unsent.current = null;
    // Closed while saving: opening the meal now would replace whatever screen is showing.
    if (left.current) return;
    // The meal is saved by now, so a failed read here must not look like a failed save.
    const askConsent = status === 'termsChanged' ? askAboutNewTerms()
      : status === 'notAsked' && await foodService.isFirstAwaitingConsent(draft.id).catch(() => false);
    if (!left.current) onSent(draft.id, askConsent);
  };
  const work = useMutation({ mutationKey: ['food', 'capture'], mutationFn: (run: () => Promise<void>) => run() });
  const { mutate, isPending } = work;

  const pick = (source: 'takePhoto' | 'choosePhoto') => {
    if (isPending) return;
    reset();
    setActive(true);
    mutate(async () => {
      const photo = await photos[source]();
      if (!photo) { reset(); return; }
      const draft = await foodService.capturePhoto(photo);
      unsent.current = draft.id;
      // The screen was closed while the photo was being saved, so nobody is left to tap Send.
      if (left.current) { sendUnsent(unsent, elapsed()); return; }
      setSaved({ draftId: draft.id, photoUri: draft.photoRef ? await photos.uri(draft.photoRef) : null });
      setStep('caption');
    });
  };

  // Leaving without Send still sends the saved photo: a captured meal is never left behind silently.
  useEffect(() => {
    left.current = false;
    return () => { left.current = true; sendUnsent(unsent, elapsed()); };
  }, [elapsed]);

  const submit = (text: string) => {
    if (isPending) return;
    mutate(() => finish((input) => (saved
      ? foodService.submitPhoto(saved.draftId, { caption: text, ...input })
      : foodService.captureSentence({ text, ...input }))), { onError: () => setActive(true) });
  };

  return {
    model: { step, busy: isPending, errorText: foodErrorText(work.error), photoUri: saved?.photoUri ?? null },
    actions: {
      takePhoto: () => pick('takePhoto'),
      choosePhoto: () => pick('choosePhoto'),
      startDescribe: () => { reset(); setActive(true); work.reset(); setStep('describe'); },
      backToChoose: () => { reset(); work.reset(); setStep('choose'); },
      submit,
      discard: () => {
        if (!saved || isPending) return;
        mutate(async () => { await foodService.discard(saved.draftId); unsent.current = null; onDiscarded(); });
      },
    },
  };
}
