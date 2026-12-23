import { useRouter } from 'expo-router';
import { ExpenditureTemplate } from '@/components/templates/ExpenditureTemplate';
import { useExpenditureDetail } from '@/features/nutrition';

export default function ExpenditureRoute() {
  const router = useRouter();
  const model = useExpenditureDetail();
  return <ExpenditureTemplate model={model} onEditKcal={() => router.push({ pathname: '/settings/target', params: { field: 'kcal' } })} />;
}
