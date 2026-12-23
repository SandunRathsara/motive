import { useRouter } from 'expo-router';
import { ConsentSettings } from '@/components/organisms/ConsentSettings';
import { SettingsTemplate } from '@/components/templates/SettingsTemplate';
import { useDataExport, useDeleteAllData, useEraseLifecycle, useFaultInjection } from '@/features/data';
import { useConsent } from '@/features/consent';
import { useCurrentPlan } from '@/features/plan';
import { NutritionSettings } from '@/components/organisms/NutritionSettings';
import { SettingsRow } from '@/components/molecules/SettingsRow';
import { TrainingSettings } from '@/components/organisms/TrainingSettings';
import { useTrainingSettings } from '@/features/workouts';

export default function SettingsRoute() {
  const router = useRouter();
  const exportModel = useDataExport();
  const deleteModel = useDeleteAllData();
  const lifecycle = useEraseLifecycle();
  const verification = useFaultInjection();
  const plan = useCurrentPlan();
  const training = useTrainingSettings();
  const coachConsent = useConsent('aiCoach');
  return <SettingsTemplate
    plan={<NutritionSettings state={plan.data?.status === 'present' ? plan.data.version?.snapshot ?? null : null} loading={plan.isPending}
      onRetry={() => { void plan.refetch(); }} onEdit={(field) => router.push({ pathname: '/settings/target', params: { field } })} />}
    training={<TrainingSettings model={training.model} onOpenProgram={() => router.push('/program')} />}
    profile={{ onOpen: () => router.push('/settings/profile') }}
    aiAndConsents={<>
      <SettingsRow label="AI proxy" navigation onPress={() => router.push('/settings/proxy')} />
      <ConsentSettings model={coachConsent} />
      <SettingsRow label="What the coach can see" navigation onPress={() => router.push('/coach/context')} />
    </>}
    data={{ exportModel, deleteModel, busy: lifecycle.phase !== 'ready',
      exportPaused: verification.available && lifecycle.paused === 'afterStaging',
      onOpenReport: () => router.push('/settings/report') }}
    about={{ onOpen: () => router.push('/settings/about') }}
    health={{ onOpen: () => router.push('/settings/signals') }}
    verification={verification.available ? verification : undefined}
  />;
}
