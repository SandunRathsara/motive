import { Redirect } from 'expo-router';
import { SafetyFixturesTemplate } from '@/components/templates/SafetyFixturesTemplate';
import { useSafetyFixtureReport } from '@/features/safety';

export default function SafetyFixturesRoute() {
  const report = useSafetyFixtureReport();
  return report ? <SafetyFixturesTemplate report={report} /> : <Redirect href="/settings" />;
}
