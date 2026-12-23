import { CoachContextTemplate } from '@/components/templates/CoachContextTemplate';
import { useSentContext } from '@/features/coach';

export default function CoachContextRoute() {
  return <CoachContextTemplate model={useSentContext()} />;
}
