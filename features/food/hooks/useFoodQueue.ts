import { useEffect } from 'react';
import { AppState } from 'react-native';
import { onConsentChanged } from '@/features/consent';
import { isOnline, subscribeOnline } from '@/lib/native/connectivity';
import { foodQueue, foodService, itemRuns, recognitionConsentGranted } from '../services/food';

/**
 * The recognition queue's single mount (root layout). It runs only while the record is ready and the app is
 * in the foreground, and never gates rendering (UX-7). Erase stops it through the food erase participant.
 */
export function useFoodQueue(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    void foodService.recover(recognitionConsentGranted).then(() => { if (mounted) return foodQueue.start(); });
    foodQueue.setForeground(AppState.currentState !== 'background');
    void isOnline().then((online) => { if (mounted) foodQueue.setOnline(online); });
    const appState = AppState.addEventListener('change', (state) => {
      // `inactive` is only Control Center, a call banner or the photo picker; the run continues.
      if (state === 'active') foodQueue.setForeground(true);
      if (state === 'background') { foodQueue.setForeground(false); void itemRuns.abortAll(); }
    });
    const offline = subscribeOnline((online) => foodQueue.setOnline(online));
    const consent = onConsentChanged((kind, status) => {
      if (kind !== 'foodRecognition') return;
      const granted = status === 'granted';
      if (!granted) void itemRuns.abortAll();
      void foodQueue.consentChanged(granted);
    });
    return () => {
      mounted = false;
      appState.remove(); offline(); consent();
      void foodQueue.stop();
    };
  }, [enabled]);
}
