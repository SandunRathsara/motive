import { useRouter } from 'expo-router';
import { ConsentSettings } from '@/components/organisms/ConsentSettings';
import { SettingsTemplate } from '@/components/templates/SettingsTemplate';
import { useDataExport, useDeleteAllData, useEraseLifecycle, useFaultInjection } from '@/features/data';
import { useConsent } from '@/features/consent';
import { useCurrentPlan } from '@/features/plan';
import { useNutritionStatus } from '@/features/nutrition';
import { NutritionSettings } from '@/components/organisms/NutritionSettings';
import { SettingsRow } from '@/components/molecules/SettingsRow';
import { ConsentSettings } from '@/components/organisms/ConsentSettings';
import { useConsent } from '@/features/consent';
import { TrainingSettings } from '@/components/organisms/TrainingSettings';
import { useTrainingSettings } from '@/features/workouts';
import { VerificationScenarios } from '@/components/organisms/VerificationScenarios';
import { useVerificationScenarios } from '@/features/verification';
import { useWeightSeed } from '@/features/safety';

export default function SettingsRoute() {
  const router = useRouter();
  const exportModel = useDataExport();
  const deleteModel = useDeleteAllData();
  const lifecycle = useEraseLifecycle();
  const verification = useFaultInjection();
  const plan = useCurrentPlan();
  const training = useTrainingSettings();
  const { estimateReviewed } = useNutritionStatus();
  const scenarios = useVerificationScenarios();
  const seed = useWeightSeed();
  const foodConsent = useConsent('foodRecognition');
  const coachConsent = useConsent('aiCoach');
  return <SettingsTemplate
    plan={<NutritionSettings state={plan.data?.status === 'present' ? plan.data.version?.snapshot ?? null : null} loading={plan.isPending} estimateReviewed={estimateReviewed}
      onRetry={() => { void plan.refetch(); }} onEdit={(field) => router.push({ pathname: '/settings/target', params: { field } })} />}
    training={<TrainingSettings model={training.model} onOpenProgram={() => router.push('/program')} />}
    profile={{ onOpen: () => router.push('/settings/profile') }}
    aiAndConsents={<>
      <ConsentSettings model={foodConsent} />
      <ConsentSettings model={coachConsent} />
      <SettingsRow label="What the coach can see" navigation onPress={() => router.push('/coach/context')} />
      <SettingsRow label="AI proxy" navigation onPress={() => router.push('/settings/proxy')} />
    </>}
    data={{ exportModel, deleteModel, busy: lifecycle.phase !== 'ready',
      exportPaused: verification.available && lifecycle.paused === 'afterStaging',
      onOpenReport: () => router.push('/settings/report') }}
    about={{ onOpen: () => router.push('/settings/about') }}
    health={{ onOpen: () => router.push('/settings/signals') }}
    verification={verification.available ? verification : undefined}
    scenarios={scenarios && <VerificationScenarios model={scenarios} disabled={lifecycle.phase !== 'ready'} />}
    safetyVerification={seed ? { seed, onOpenFixtures: () => router.push('/settings/safety-fixtures'), onOpenGallery: () => router.push('/settings/safety-gallery') } : undefined}
  />;
}
