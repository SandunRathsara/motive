import { useCallback } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { TodayTemplate } from '@/components/templates/TodayTemplate';
import { TodayTrendLine } from '@/components/organisms/TodayTrendLine';
import { useTodayTrendLine } from '@/features/health';
import { useNutritionStatus } from '@/features/nutrition';
import { TodayNutritionStatus } from '@/components/organisms/TodayNutritionStatus';
import { usePlanChangeActions, useRecommendation, useTodayPlan } from '@/features/plan';
import { useDataCards } from '@/features/safety';
import { useTodayTraining } from '@/features/workouts';
import { TodayDataCards } from '@/components/organisms/safety/TodayDataCards';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { TodayTrainingCard } from '@/components/organisms/TodayTrainingCard';
import { RecommendationCard } from '@/components/organisms/RecommendationCard';
import { QuickAddSet } from '@/components/molecules/QuickAddSet';
import { QuickAddFood } from '@/components/molecules/QuickAddFood';
import { QuickAddRow } from '@/components/molecules/QuickAddRow';
import { TodayIntake } from '@/components/organisms/TodayIntake';
import { useTodayIntake } from '@/features/food';
export default function TodayRoute() {
  const router = useRouter();
  const trend = useTodayTrendLine();
  const plan = useTodayPlan();
  const training = useTodayTraining();
  const nutrition = useNutritionStatus();
  const recommendation = useRecommendation();
  const planActions = usePlanChangeActions();
  // Today stays mounted, and the change may be settled on another screen, so a failure is only shown until it is left.
  const { clearFailure, failure } = planActions;
  useFocusEffect(useCallback(() => clearFailure, [clearFailure]));
  const dataCards = useDataCards();
  const intake = useTodayIntake();
  const addFood = () => router.push('/food/add');
  // `today` rather than nothing, so Fuel leaves any earlier day it was showing.
  const openFuel = () => router.navigate({ pathname: '/fuel', params: { date: 'today' } });
  // Resume, or start the next template, then land on the session where the Recommended Set is one tap away.
  const openSession = () => { void training.open().then((id) => { if (id) router.push({ pathname: '/session/[id]', params: { id } }); }); };
  return <TodayTemplate model={plan} estimateReviewed={nutrition.estimateReviewed}
    nutritionStatus={<TodayNutritionStatus model={nutrition} onOpenReviews={() => router.push('/expenditure')} />}
    onOpenSettings={() => router.push('/settings')}
    onEditKcal={() => router.push('/expenditure')}
    onOpenPlan={() => router.push('/plan')}
    recommendation={<>
      {/* A refused Apply takes its card away or replaces it, so the reason is told here instead. */}
      <InlineNotice text={failure && failure.number !== recommendation?.number ? failure.text : undefined} error />
      {recommendation && <RecommendationCard model={recommendation} actions={planActions}
        onWhy={(number) => router.push({ pathname: '/plan/[number]', params: { number: String(number) } })} />}
    </>}
    onEditProtein={() => router.push({ pathname: '/settings/target', params: { field: 'protein' } })}
    dataCards={<TodayDataCards model={dataCards} />}
    intake={<TodayIntake model={intake} onOpenKcal={() => router.push('/expenditure')} onOpenFuel={openFuel}
      onOpenDay={(date) => router.navigate({ pathname: '/fuel', params: { date } })} onAddFood={addFood} />}
    training={<TodayTrainingCard model={training.model} busy={training.starting} onOpen={openSession} />}
    quickAdd={<>
      {/* Beside the pinned controls, so a failed start is seen wherever the page is scrolled. */}
      <InlineNotice text={training.errorText} error />
      <QuickAddRow><QuickAddFood onPress={addFood} /><QuickAddSet model={training.model} busy={training.starting} onPress={openSession} /></QuickAddRow>
    </>}
    trendLine={<TodayTrendLine candidate={trend.data ?? null}
      onPress={(type) => router.push({ pathname: '/settings/signal/[type]', params: { type } })} />} />;
}
