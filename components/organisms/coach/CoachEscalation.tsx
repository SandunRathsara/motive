import type { CoachCardAction, CoachItemViewModel } from '@/features/coach';
import { EscalationCard } from '@/components/organisms/safety/EscalationCard';

/** The one place chat renders the shared Escalation Card (SAFE-4); its text and actions are fixed by the safety feature. */
export function CoachEscalation({ card, onAction }: {
  card: Extract<CoachItemViewModel, { kind: 'escalation' }>['card'];
  onAction: (action: CoachCardAction) => void;
}) {
  return <EscalationCard model={card} onAction={onAction} />;
}
