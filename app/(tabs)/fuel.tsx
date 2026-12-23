import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ConsentSheet } from '@/components/organisms/ConsentSheet';
import { LoggedDayMark } from '@/components/organisms/LoggedDayMark';
import { FuelDayTemplate } from '@/components/templates/FuelDayTemplate';
import { useConsent } from '@/features/consent';
import { useFuelDay } from '@/features/food';
import { useLoggedDay } from '@/features/nutrition';

export default function FuelRoute() {
  const router = useRouter();
  const { date } = useLocalSearchParams<{ date?: string }>();
  const fuel = useFuelDay(date);
  const loggedDay = useLoggedDay(fuel.day);
  const consent = useConsent('foodRecognition');
  const [asking, setAsking] = useState(false);
  return <>
    <FuelDayTemplate model={fuel.model} errorText={fuel.errorText} dayStatus={<LoggedDayMark model={loggedDay} />}
      onAddFood={() => router.push('/food/add')}
      onOpenDay={(day) => router.setParams({ date: day === fuel.today ? 'today' : day })}
      onOpenKcal={() => router.push('/expenditure')}
      onOpenDraft={(id) => router.push({ pathname: '/food/[kind]/[id]', params: { kind: 'draft', id } })}
      onOpenEntry={(id) => router.push({ pathname: '/food/[kind]/[id]', params: { kind: 'entry', id } })}
      onRetry={fuel.retry} onDiscard={fuel.discard} onEnable={() => setAsking(true)}
      onDraftSafety={(id, action) => fuel.safetyAction({ kind: 'draft', id }, action)}
      onEntrySafety={(id, action) => fuel.safetyAction({ kind: 'entry', id }, action)} />
    {asking && <ConsentSheet model={consent} mode="ask" onClose={() => setAsking(false)} />}
  </>;
}
