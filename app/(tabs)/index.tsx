import { useRouter } from 'expo-router';
import { TodayTemplate } from '@/components/templates/TodayTemplate';
import { TodayTrendLine } from '@/components/organisms/TodayTrendLine';
import { useTodayTrendLine } from '@/features/health';
import { usePlanChangeActions, useRecommendation, useTodayPlan } from '@/features/plan';
import { useTodayTraining } from '@/features/workouts';
import { TodayTrainingCard } from '@/components/organisms/TodayTrainingCard';
import { RecommendationCard } from '@/components/organisms/RecommendationCard';
import { QuickAddSet } from '@/components/molecules/QuickAddSet';
export default function TodayRoute() {
  const router = useRouter();
  const trend = useTodayTrendLine();
  const plan = useTodayPlan();
  const training = useTodayTraining();
  const recommendation = useRecommendation();
  const planActions = usePlanChangeActions();
  // Resume, or start the next template, then land on the session where the chip is one tap away.
  const openSession = () => { void training.open().then((id) => { if (id) router.push({ pathname: '/session/[id]', params: { id } }); }); };
  return <TodayTemplate model={plan}
    onOpenSettings={() => router.push('/settings')}
    onOpenPlan={() => router.push('/plan')}
    recommendation={recommendation && <RecommendationCard model={recommendation} actions={planActions}
      onWhy={(number) => router.push({ pathname: '/plan/[number]', params: { number: String(number) } })} />}
    onEditKcal={() => router.push({ pathname: '/settings/target', params: { field: 'kcal' } })}
    onEditProtein={() => router.push({ pathname: '/settings/target', params: { field: 'protein' } })}
    training={<TodayTrainingCard model={training.model} busy={training.starting} errorText={training.errorText} onOpen={openSession} />}
    quickAdd={<QuickAddSet model={training.model} busy={training.starting} onPress={openSession} />}
    trendLine={<TodayTrendLine candidate={trend.data ?? null}
      onPress={(type) => router.push({ pathname: '/settings/signal/[type]', params: { type } })} />} />;
}
