import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  buildPlanChangeDetail, buildPlanScreen, buildRecommendation, planChangeErrorText,
  type PlanChangeDetailViewModel, type PlanScreenViewModel, type RecommendationViewModel,
} from '../plan-changes.view-models';
import type { ExplainedPlanChange } from '../plan-changes.types';
import { planChangeService } from '../services/plan-change-service';
import { planKeys } from './query-keys';

const useDetailQuery = (number: number | null) => useQuery({
  queryKey: planKeys.change(number), enabled: number !== null,
  queryFn: () => planChangeService.byNumber(number!),
});

/** One Plan Change with its frozen snapshot and deterministic explanation. */
export function usePlanChange(number: number | null): { status: 'loading' | 'error' | 'ready'; value: ExplainedPlanChange | null } {
  const query = useDetailQuery(number);
  if (number === null) return { status: 'ready', value: null };
  if (query.isPending) return { status: 'loading', value: null };
  return query.isError ? { status: 'error', value: null } : { status: 'ready', value: query.data };
}

/** The explanation screen behind Why? and history rows (PLAN-4, PLAN-11). */
export function usePlanChangeDetail(number: number | null): PlanChangeDetailViewModel {
  const query = useDetailQuery(number);
  if (number === null) return { status: 'missing' };
  if (query.isPending) return { status: 'loading' };
  if (query.isError) return { status: 'error', retry: () => { void query.refetch(); } };
  return query.data ? { status: 'ready', ...buildPlanChangeDetail(query.data) } : { status: 'missing' };
}

/** Today's single recommendation slot: null hides it (TODAY-2). A failed read hides it too; the Plan screen reports it. */
export function useRecommendation(): RecommendationViewModel | null {
  const query = useQuery({ queryKey: planKeys.pendingChange, queryFn: () => planChangeService.pending() });
  return query.data && !query.isError ? buildRecommendation(query.data) : null;
}

/** S13. */
export function usePlanScreen(): PlanScreenViewModel {
  const query = useQuery({ queryKey: planKeys.screen, queryFn: () => planChangeService.screen() });
  if (query.isPending) return { status: 'loading' };
  const content = query.isError ? null : buildPlanScreen(query.data);
  return content ? { status: 'ready', ...content } : { status: 'error', retry: () => { void query.refetch(); } };
}

export interface PlanChangeActions {
  apply: (number: number) => void;
  notNow: (number: number) => void;
  revert: (number: number) => void;
  busy: boolean;
  /** The change whose action failed, so its message never shows on another one. */
  failure: { number: number; text: string } | null;
}

/** Apply, Not now and Revert. The screen changes only after the commit, when every read is refreshed. */
export function usePlanChangeActions(): PlanChangeActions & { clearFailure: () => void } {
  const client = useQueryClient();
  const { mutate, reset, isPending, error, variables } = useMutation({
    mutationKey: planKeys.resolveChange,
    mutationFn: ({ action, number }: { action: 'apply' | 'notNow' | 'revert'; number: number }) => planChangeService[action](number),
    // Also after a refusal: the change on screen was no longer current.
    onSettled: () => client.invalidateQueries(),
  });
  const run = useCallback((action: 'apply' | 'notNow' | 'revert') => (number: number) => mutate({ action, number }), [mutate]);
  const text = planChangeErrorText(error);
  return { apply: run('apply'), notNow: run('notNow'), revert: run('revert'), busy: isPending, failure: text && variables ? { number: variables.number, text } : null, clearFailure: reset };
}
