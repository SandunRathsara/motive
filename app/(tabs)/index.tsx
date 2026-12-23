import { useRouter } from 'expo-router';
import { TodayTemplate } from '@/components/templates/TodayTemplate';
import { TodayTrendLine } from '@/components/organisms/TodayTrendLine';
import { useTodayTrendLine } from '@/features/health';
import { useNutritionStatus } from '@/features/nutrition';
import { TodayNutritionStatus } from '@/components/organisms/TodayNutritionStatus';
import { usePlanChangeActions, useRecommendation, useTodayPlan } from '@/features/plan';
import { useDataCards } from '@/features/safety';
import { useTodayTraining } from '@/features/workouts';
import { TodayDataCards } from '@/components/organisms/safety/TodayDataCards';
import { TodayTrainingCard } from '@/components/organisms/TodayTrainingCard';
import { RecommendationCard } from '@/components/organisms/RecommendationCard';
import { QuickAddSet } from '@/components/molecules/QuickAddSet';
export default function TodayRoute() {
  const router = useRouter();
  const trend = useTodayTrendLine();
  const plan = useTodayPlan();
  const training = useTodayTraining();
  const nutrition = useNutritionStatus();
  const recommendation = useRecommendation();
  const planActions = usePlanChangeActions();
  const dataCards = useDataCards();
  // Resume, or start the next template, then land on the session where the Recommended Set is one tap away.
  const openSession = () => { void training.open().then((id) => { if (id) router.push({ pathname: '/session/[id]', params: { id } }); }); };
  return <TodayTemplate model={plan} estimateReviewed={nutrition.estimateReviewed}
    nutritionStatus={<TodayNutritionStatus model={nutrition} />}
    onOpenSettings={() => router.push('/settings')}
    onEditKcal={() => router.push('/expenditure')}
    onOpenPlan={() => router.push('/plan')}
    recommendation={recommendation && <RecommendationCard model={recommendation} actions={planActions}
      onWhy={(number) => router.push({ pathname: '/plan/[number]', params: { number: String(number) } })} />}
    onEditProtein={() => router.push({ pathname: '/settings/target', params: { field: 'protein' } })}
    dataCards={<TodayDataCards model={dataCards} />}
    training={<TodayTrainingCard model={training.model} busy={training.starting} errorText={training.errorText} onOpen={openSession} />}
    quickAdd={<QuickAddSet model={training.model} busy={training.starting} onPress={openSession} />}
    trendLine={<TodayTrendLine candidate={trend.data ?? null}
      onPress={(type) => router.push({ pathname: '/settings/signal/[type]', params: { type } })} />} />;
}
