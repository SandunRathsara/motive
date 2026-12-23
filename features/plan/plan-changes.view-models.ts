import type { PlanChangeExplanation, PlanChangeRecord } from '@/lib/contracts/plan-change';
import { goalOptions } from '@/lib/contracts/nutrition-inputs';
import { PlanChangeError } from './plan-changes.core';
import type { ExplainedPlanChange, PlanChangeDetail, PlanScreenData } from './plan-changes.types';
import type { PlanState, PlanVersion } from './plan.schemas';

/** View models for Today's recommendation, the explanation and the Plan screen (S13). Pure. */

export interface RecommendationViewModel {
  number: number;
  /** "Plan Change #3". */
  numberText: string;
  title: string;
  beforeText: string;
  afterText: string;
  why: string;
  /** Expected effect with its horizon (PLAN-2). */
  effectText: string;
}

export interface PlanChangeDetailContent extends Omit<PlanChangeExplanation, 'evidence'> {
  number: number;
  numberText: string;
  /** "Proposed on 9 Nov 2026", "Not now on 9 Nov 2026". */
  stateText: string;
  evidence: readonly { label: string; value: string }[];
  /** Shown as "Not used in the decision" (TRN-11). */
  context: readonly { label: string; value: string }[];
  pending: boolean;
  revertible: boolean;
}
export type PlanChangeDetailViewModel = { status: 'loading' | 'missing' } | { status: 'error'; retry: () => void } | ({ status: 'ready' } & PlanChangeDetailContent);

export interface PlanVersionRowViewModel {
  number: number;
  label: string;
  dateText: string;
  sourceText: string;
  diffLines: readonly string[];
  /** Opens the snapshot and explanation of the Plan Change behind this version; null for other sources. */
  changeNumber: number | null;
  /** Set only on an applied change that can still be reverted (PLAN-8). */
  revertNumber: number | null;
}
export interface PlanScreenContent {
  proposed: RecommendationViewModel | null;
  current: { label: string; sinceText: string; rows: readonly { label: string; value: string }[] };
  versions: readonly PlanVersionRowViewModel[];
  /** Declined and superseded proposals, listed collapsed and labelled (PLAN-11). */
  notApplied: readonly { number: number; title: string; stateText: string }[];
  skippedText: string | null;
}
export type PlanScreenViewModel = { status: 'loading' } | { status: 'error'; retry: () => void } | ({ status: 'ready' } & PlanScreenContent);

const number = (value: number) => value.toLocaleString();
const sessions = (value: number) => `${value} ${value === 1 ? 'session' : 'sessions'}`;
const date = (epochMs: number) => new Date(epochMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const goalLabel = (goal: PlanState['goal']) => goalOptions.find((option) => option.value === goal)?.label ?? goal;
const rate = (value: number | null) => (value === null ? 'none' : `${String(value).replace('-', '−')}% a week`);

/** "kcal 2,350 → 2,200", one line per changed field; bookkeeping fields stay out of the diff. */
export function planDiffLines(version: PlanVersion): string[] {
  const { diff } = version;
  const change = <T>(label: string, entry: { from: T | null; to: T } | undefined, text: (value: T) => string) => {
    if (!entry) return [];
    // A null rate preset is a value (Maintenance); on Plan v1 nothing came before.
    return [version.number === 1 ? `${label} ${text(entry.to)}` : `${label} ${text(entry.from as T)} → ${text(entry.to)}`];
  };
  const deload = diff.deload
    ? [version.source !== 'Revert' && diff.deload.to ? `Deload for the next ${diff.deload.to.sessions === 1 ? 'session' : sessions(diff.deload.to.sessions)}` : 'Deload ended early'] : [];
  return [
    ...change('Goal', diff.goal, goalLabel), ...change('Rate', diff.ratePreset, rate),
    ...change('kcal', diff.kcalTarget, number), ...change('Protein floor (g)', diff.proteinFloorG, number),
    ...change('Weekly sessions', diff.weeklySessionTarget, number),
    ...(diff.trainingProgram ? [version.number === 1 ? 'Starter Training Program' : 'Training Program edited'] : []),
    ...deload,
  ];
}

export function planSourceText(version: Pick<PlanVersion, 'source' | 'sourceRef'>): string {
  if (version.source === 'Plan Change') return `Plan Change #${version.sourceRef}`;
  return version.source === 'Revert' ? `Revert of #${version.sourceRef}` : version.source;
}

function stateText(change: PlanChangeRecord): string {
  const resolved = change.resolvedAt === null ? '' : ` on ${date(change.resolvedAt)}`;
  switch (change.state) {
    case 'proposed': return `Proposed on ${date(change.createdAt)}`;
    case 'applied': return `Applied${resolved}`;
    case 'declined': return `Not now${resolved}`;
    case 'reverted': return `Reverted${resolved}`;
    case 'superseded': return `${change.supersededBy === 'userEdit' ? 'Replaced by a change you made' : 'Replaced by a newer review'}${resolved}`;
  }
}

export const buildRecommendation = ({ change, explanation }: ExplainedPlanChange): RecommendationViewModel => ({
  number: change.number, numberText: `Plan Change #${change.number}`, title: explanation.title,
  beforeText: explanation.beforeText, afterText: explanation.afterText, why: explanation.why,
  effectText: `${explanation.effect} ${explanation.horizon}`,
});

export function buildPlanChangeDetail({ change, explanation, revertible }: PlanChangeDetail): PlanChangeDetailContent {
  const { evidence, ...text } = explanation;
  const rows = (context: boolean) => evidence.filter((row) => (row.context ?? false) === context).map(({ label, value }) => ({ label, value }));
  return {
    ...text, number: change.number, numberText: `Plan Change #${change.number}`, stateText: stateText(change),
    evidence: rows(false), context: rows(true), pending: change.state === 'proposed', revertible,
  };
}

export function buildPlanScreen({ versions, changes, revertible, skippedCount }: PlanScreenData): PlanScreenContent | null {
  const current = versions[0];
  if (!current) return null;
  const { snapshot } = current;
  const pending = changes.find(({ change }) => change.state === 'proposed');
  const explained = new Set(changes.map(({ change }) => change.number));
  return {
    proposed: pending ? buildRecommendation(pending) : null,
    current: {
      label: `Plan v${current.number}`, sinceText: `Since ${date(current.createdAt)}`,
      rows: [
        { label: 'Goal', value: snapshot.ratePreset === null ? goalLabel(snapshot.goal) : `${goalLabel(snapshot.goal)}, ${rate(snapshot.ratePreset)}` },
        { label: 'kcal target', value: `${number(snapshot.kcalTarget)} kcal` },
        { label: 'Protein floor', value: `${number(snapshot.proteinFloorG)} g` },
        { label: 'Weekly target', value: sessions(snapshot.weeklySessionTarget) },
        { label: 'Training Program', value: snapshot.trainingProgram.rotation.map((template) => template.name).join(', ') },
      ],
    },
    versions: versions.map((version) => {
      const reference = version.source === 'Plan Change' || version.source === 'Revert' ? version.sourceRef : null;
      return {
        number: version.number, label: `Plan v${version.number}`, dateText: date(version.createdAt), sourceText: planSourceText(version),
        diffLines: planDiffLines(version), changeNumber: reference !== null && explained.has(reference) ? reference : null,
        revertNumber: version.source === 'Plan Change' && reference !== null && revertible.includes(reference) ? reference : null,
      };
    }),
    notApplied: changes.filter(({ change }) => change.state === 'declined' || change.state === 'superseded')
      .map(({ change, explanation }) => ({ number: change.number, title: explanation.title, stateText: stateText(change) })),
    skippedText: skippedCount ? `${skippedCount} ${skippedCount === 1 ? 'Plan Change couldn’t be read and was' : 'Plan Changes couldn’t be read and were'} skipped.` : null,
  };
}

/** A failed commit leaves the proposal exactly as it was (DATA-2). */
export function planChangeErrorText(error: unknown): string | undefined {
  if (!error) return undefined;
  if (error instanceof PlanChangeError) {
    return error.code === 'notPending' ? 'This suggestion is no longer current. Nothing was changed.' : 'This change can no longer be reverted. Nothing was changed.';
  }
  return 'Not saved. Nothing was changed. Try again.';
}
