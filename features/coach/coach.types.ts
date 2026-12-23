import type { PlanChangeExplanation } from '@/lib/contracts/plan-change';
import type { EscalationAction, EscalationCardViewModel } from '@/features/safety';
import type { Citation } from './coach.schemas';

/** Whether a question can be sent. Only `ready` sends; every other state says why in `reasonText`. */
export type CoachAccessState = 'loading' | 'notConfigured' | 'consentNeeded' | 'offline' | 'ready';
export interface CoachAccess { state: CoachAccessState; reasonText: string | null }

export interface CitationChipViewModel { key: string; label: string; available: boolean; citation: Citation }
export interface ExplainedChangeViewModel { number: number; stateText: string; explanation: PlanChangeExplanation }

export type CoachItemViewModel =
  | { kind: 'question'; id: string; text: string; statusText: string | null }
  | { kind: 'answer'; id: string; text: string; insufficientData: boolean; citations: readonly CitationChipViewModel[] }
  | { kind: 'fallback'; id: string; reasonText: string; insufficientText: string | null; change: ExplainedChangeViewModel | null }
  | { kind: 'escalation'; id: string; card: EscalationCardViewModel; noteText: string | null };

export type CoachConversationViewModel =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | {
    status: 'ready';
    /** The Plan Change this thread is about (PLAN-4). */
    anchor: ExplainedChangeViewModel | null;
    items: readonly CoachItemViewModel[];
    skippedText: string | null;
    closed: boolean;
    sending: boolean;
  };

/** Why a message was not sent. */
export type BlockedReason = 'empty' | 'busy' | 'consentRequired' | 'offline' | 'safetyCheckFailed' | 'notSaved' | 'closed';
/** What the screen does after an action. */
export type CoachSendOutcome = 'committed' | 'kept' | 'consentNeeded';
export type CoachCardOutcome = 'consentNeeded' | 'closed' | 'done';
export type CoachCardAction = EscalationAction;

export type CoachOverviewViewModel =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; changes: readonly ExplainedChangeViewModel[] };

export interface AskCoachViewModel {
  /** `consent` opens the consent sheet first; `disabled` says why once that is known (COACH-6). */
  status: 'ask' | 'consent' | 'disabled';
  reasonText: string | null;
}

export interface LabelledRow { label: string; value: string; note?: string }
export interface LabelledSection { title: string; rows: readonly LabelledRow[] }
export interface SentContextViewModel { sentText: string; sections: readonly LabelledSection[]; /** Byte for byte what was sent. */ exactText: string }

export type CitedSourceViewModel =
  | { status: 'loading' } | { status: 'error'; retry: () => void } | { status: 'missing' }
  | { status: 'ready'; title: string; rows: readonly LabelledRow[] };

export interface CoachThreadRowViewModel { id: string; title: string; detail: string }
export type CoachThreadListViewModel =
  | { status: 'loading' } | { status: 'error'; retry: () => void }
  | { status: 'ready'; threads: readonly CoachThreadRowViewModel[]; skippedText: string | null };
