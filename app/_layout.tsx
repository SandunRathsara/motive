import '../global.css';
import { useEffect, useRef } from 'react';
import { Stack, ThemeProvider, useRouter } from 'expo-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { navigationTheme } from '@/lib/theme/navigation';
import { queryClient } from '@/lib/query/client';
import { RecoveryTemplate } from '@/components/templates/RecoveryTemplate';
import { EraseStatusTemplate } from '@/components/templates/EraseStatusTemplate';
import { useRecordGate, useRecordRecovery } from '@/features/record-recovery';
import { useUncleanExitTracking } from '@/features/metrics';
import { healthSignalTypes, signalTitles, useHealthSyncOnOpen } from '@/features/health';
import { useEraseLifecycle } from '@/features/data';
import { useReviewsOnOpen } from '@/features/reviews';
import { useWeightChangeWatch } from '@/features/safety';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { useOnboardingGate } from '@/features/onboarding';
import { useFoodQueue } from '@/features/food';

export default function RootLayout() {
  const router = useRouter();
  const record = useRecordGate();
  const gate = useOnboardingGate(record);
  const recovery = useRecordRecovery(gate);
  const lifecycle = useEraseLifecycle();
  const generation = useRecordLifecycle((state) => state.eraseGeneration);
  const resetGeneration = useRef(generation);
  const resetPending = useRef(false);
  useUncleanExitTracking(gate.status === 'ready' && (lifecycle.phase === 'ready' || lifecycle.phase === 'exporting'));
  useHealthSyncOnOpen(gate.status === 'ready' && (lifecycle.phase === 'ready' || lifecycle.phase === 'exporting'));
  useReviewsOnOpen(gate.status === 'ready' && (lifecycle.phase === 'ready' || lifecycle.phase === 'exporting'));
  useWeightChangeWatch(gate.status === 'ready' && (lifecycle.phase === 'ready' || lifecycle.phase === 'exporting'));
  useFoodQueue(gate.status === 'ready' && (lifecycle.phase === 'ready' || lifecycle.phase === 'exporting'));

  useEffect(() => {
    // Also cover launch-resumed erases, which deliberately don't bump the generation.
    if (lifecycle.phase === 'erasing' || lifecycle.phase === 'erase-blocked') resetPending.current = true;
    if (gate.status !== 'ready' || lifecycle.phase !== 'ready') return;
    if (!resetPending.current && resetGeneration.current === generation) return;
    resetPending.current = false;
    resetGeneration.current = generation;
    // SDK 58: use href navigation, not removed resetRoot/partial-state reset APIs.
    // Erasure clears old Settings/tab history before starting a fresh in-memory form.
    if (router.canGoBack()) router.dismissAll();
    router.replace('/onboarding');
  }, [gate.status, lifecycle.phase, generation, router]);

  let content;
  // These blockers must precede opening: a resumed erase can leave the record gate opening.
  if (lifecycle.phase === 'erasing' || lifecycle.phase === 'erase-blocked') {
    content = <EraseStatusTemplate phase={lifecycle.phase} paused={lifecycle.paused} onRetry={lifecycle.retry} />;
  } else if (gate.status === 'opening') content = null;
  else if (gate.status === 'recovery') content = <RecoveryTemplate model={recovery} />;
  else content = <Stack screenOptions={{ animation: 'none', headerTransparent: false }}>
    <Stack.Protected guard={gate.onboardingStatus === 'none'} redirectTo="/">
      <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
    </Stack.Protected>
    <Stack.Protected guard={gate.onboardingStatus === 'present'} redirectTo="/onboarding">
    {/* Never shown as a header; it is the back label of screens pushed from a tab (otherwise "(tabs)"). */}
    <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Back' }} />
    <Stack.Screen name="session/[id]/index" options={{ title: 'Session' }} />
    <Stack.Screen name="session/[id]/summary" options={{ title: 'Summary' }} />
    <Stack.Screen name="program" options={{ title: 'Training Program' }} />
    <Stack.Screen name="history/[exerciseId]" options={{ title: 'Exercise history' }} />
    <Stack.Screen name="expenditure" options={{ title: 'Expenditure' }} />
    <Stack.Screen name="plan/index" options={{ title: 'Plan' }} />
    <Stack.Screen name="plan/[number]" options={{ title: 'Plan Change' }} />
    <Stack.Screen name="food/add" options={{ title: 'Add food' }} />
    <Stack.Screen name="food/[kind]/[id]" options={{ title: 'Meal' }} />
    <Stack.Screen name="coach/thread" options={{ title: 'Conversation' }} />
    <Stack.Screen name="coach/threads" options={{ title: 'Earlier conversations' }} />
    <Stack.Screen name="coach/context" options={{ title: 'What the coach can see' }} />
    <Stack.Screen name="coach/source" options={{ title: 'Source' }} />
    <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
    <Stack.Screen name="settings/profile" options={{ title: 'Profile' }} />
    <Stack.Screen name="settings/target" options={{ title: 'Edit targets' }} />
    <Stack.Screen name="settings/report" options={{ title: 'Phase 1 report' }} />
    <Stack.Screen name="settings/about" options={{ title: 'About' }} />
    <Stack.Screen name="settings/proxy" options={{ title: 'AI proxy' }} />
    <Stack.Screen name="settings/safety-fixtures" options={{ title: 'Safety fixtures' }} />
    <Stack.Screen name="settings/safety-gallery" options={{ title: 'Escalation Cards' }} />
    <Stack.Screen name="settings/signals" options={{ title: 'Health Signals' }} />
    <Stack.Screen name="settings/signal/[type]" options={({ route }) => {
      const type = (route.params as { type?: string } | undefined)?.type;
      const signal = healthSignalTypes.find((candidate) => candidate === type);
      return { title: signal ? signalTitles[signal] : 'Signal' };
    }} />
    </Stack.Protected>
  </Stack>;
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={navigationTheme}>{content}</ThemeProvider>
    </QueryClientProvider>
  );
}
