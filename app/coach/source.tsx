import { useLocalSearchParams } from 'expo-router';
import { CoachSourceTemplate } from '@/components/templates/CoachSourceTemplate';
import { parseSourceTarget, useCitedSource } from '@/features/coach';

export default function CoachSourceRoute() {
  const params = useLocalSearchParams();
  return <CoachSourceTemplate model={useCitedSource(parseSourceTarget(params))} />;
}
