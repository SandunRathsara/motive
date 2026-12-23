import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { listPlanChanges } from '@/features/plan';
import { useLastCoachingContext } from '@/store/last-coaching-context';
import type { CitedSourceViewModel, CoachOverviewViewModel, CoachThreadListViewModel, SentContextViewModel } from '../coach.types';
import { formatMoment, recentChanges, sentContext, skippedText, threadRow } from '../coach.view-models';
import { coachRepository } from '../services/coach';
import { readCitedSource, type SourceTarget } from '../services/coach-sources';
import { coachKeys } from './query-keys';

function unread(query: Pick<UseQueryResult, 'isPending' | 'refetch'>) {
  return query.isPending ? { status: 'loading' as const } : { status: 'error' as const, retry: () => { void query.refetch(); } };
}

/** Deterministic Plan Change explanations: what the tab offers without consent, offline or without a provider (COACH-3). */
export function useCoachOverview(): CoachOverviewViewModel {
  const query = useQuery({ queryKey: coachKeys.changes, queryFn: () => listPlanChanges() });
  return query.data ? { status: 'ready', changes: recentChanges(query.data) } : unread(query);
}

/** Earlier conversations, newest first (COACH-5). */
export function useCoachThreads(): CoachThreadListViewModel {
  const query = useQuery({ queryKey: coachKeys.threads, queryFn: () => coachRepository.listSummaries() });
  return query.data ? { status: 'ready', threads: query.data.rows.map(threadRow), skippedText: skippedText(query.data.skippedCount, 'conversation') } : unread(query);
}

/** What the coach can see: exactly the last request, or null when nothing was sent since launch (COACH-4, PHR-1). */
export function useSentContext(): SentContextViewModel | null {
  const sent = useLastCoachingContext((state) => state.sent);
  return sent && sentContext(sent.body, `Sent ${formatMoment(sent.at)}`);
}

/** The values behind a citation chip, read from the record as it is now. */
export function useCitedSource(target: SourceTarget | null): CitedSourceViewModel {
  const query = useQuery({
    queryKey: coachKeys.source(target?.kind ?? '', target?.id ?? '', target?.day ?? null),
    queryFn: () => (target ? readCitedSource(target) : null),
    // The record can change under any screen; nothing invalidates this key.
    staleTime: 0, gcTime: 0,
  });
  if (query.data === undefined) return unread(query);
  return query.data ? { status: 'ready', ...query.data } : { status: 'missing' };
}
