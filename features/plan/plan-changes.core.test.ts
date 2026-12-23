import type { PlanChangeDirection, PlanChangeEvaluation, PlanChangeKind, PlanChangeRecord } from '@/lib/contracts/plan-change';
import { isRevertible, isSuppressed, nextHeld, pendingChange, revertWindowMs, suppressionMs, transition, type LifecycleEvent, type LifecycleState } from './plan-changes.core';
import type { PlanVersion } from './plan.schemas';

const t0 = Date.UTC(2026, 10, 9, 10);
const DAY = 86_400_000;
const empty: LifecycleState = { lastNumber: 0, changes: [], held: [] };
const fires = (direction: PlanChangeDirection = 'down', after = 3): PlanChangeEvaluation => ({ status: 'candidate', candidate: { direction, before: 4, after, snapshot: { version: 1 } } });
const quiet: PlanChangeEvaluation = { status: 'noFire', reason: 'onTarget' };
const review = (...inputs: [PlanChangeKind, PlanChangeEvaluation][]): LifecycleEvent => ({ type: 'review', inputs: inputs.map(([kind, evaluation]) => ({ kind, evaluation })) });

/** Applies events, filling the free slot from `current` after each one as the service does. */
function play(state: LifecycleState, steps: readonly [LifecycleEvent, number][], current: Partial<Record<PlanChangeKind, PlanChangeEvaluation>> = {}) {
  let next = state;
  for (const [event, at] of steps) {
    next = transition(next, event, at);
    for (let kind = nextHeld(next); kind; kind = nextHeld(next)) next = transition(next, { type: 'offer', kind, evaluation: current[kind] ?? quiet }, at);
    expect(next.changes.filter((change) => change.state === 'proposed').length).toBeLessThanOrEqual(1);
  }
  return next;
}
const states = (state: LifecycleState) => state.changes.map(({ number, kind, state: value, supersededBy }) => [number, kind, value, supersededBy]);

test('several due kinds: priority picks one, the rest are held by name and re-evaluated when the slot frees (PLAN-5)', () => {
  const current = { kcal: fires('down'), deload: fires(null), frequency: fires('down'), protein: fires('up') };
  const all = review(['protein', current.protein], ['frequency', current.frequency], ['deload', current.deload], ['kcal', current.kcal]);
  let state = play(empty, [[all, t0]], current);
  expect(pendingChange(state)).toMatchObject({ number: 1, kind: 'kcal' });
  expect([...state.held].sort()).toEqual(['deload', 'frequency', 'protein']);
  // Deload no longer fires when the slot frees, and Frequency Change now has other values.
  state = play(state, [[{ type: 'notNow', number: 1 }, t0 + 1]], { frequency: fires('down', 2), protein: current.protein });
  expect(pendingChange(state)).toMatchObject({ number: 2, kind: 'frequency', after: 2, createdAt: t0 + 1 });
  expect(state.held).toEqual(['protein']);
});

test('a higher-priority candidate never displaces a pending change', () => {
  const state = play(empty, [[review(['frequency', fires()]), t0], [review(['kcal', fires()]), t0 + 1]], { frequency: fires(), kcal: fires() });
  expect(pendingChange(state)?.kind).toBe('frequency');
  expect(state.held).toEqual(['kcal']);
});

test.each<[string, LifecycleEvent, [number, PlanChangeKind, string, string | null][]]>([
  ['the next review of the same kind', review(['frequency', quiet]), [[1, 'frequency', 'superseded', 'nextReview']]],
  ['a review of another kind', review(['kcal', quiet]), [[1, 'frequency', 'proposed', null]]],
  ['a user edit of its field', { type: 'userEdit', kinds: ['frequency'] }, [[1, 'frequency', 'superseded', 'userEdit']]],
  ['a user edit of another field', { type: 'userEdit', kinds: ['kcal', 'protein'] }, [[1, 'frequency', 'proposed', null]]],
])('supersession by %s (PLAN-3)', (_, event, expected) => {
  const state = play(play(empty, [[review(['frequency', fires()]), t0]], { frequency: fires() }), [[event, t0 + DAY]]);
  expect(states(state)).toEqual(expected);
});

test('a proposal never expires with time', () => {
  const state = play(empty, [[review(['deload', fires(null)]), t0]], { deload: fires(null) });
  expect(play(state, [[review(['frequency', quiet]), t0 + 400 * DAY]])).toMatchObject({ changes: [{ state: 'proposed' }] });
});

test('superseding does not suppress: the same review can propose again under a new number', () => {
  const state = play(empty, [[review(['frequency', fires()]), t0], [review(['frequency', fires()]), t0 + 7 * DAY]], { frequency: fires() });
  expect(states(state)).toEqual([[1, 'frequency', 'superseded', 'nextReview'], [2, 'frequency', 'proposed', null]]);
});

describe('suppression (PLAN-9)', () => {
  const declined = play(empty, [[review(['frequency', fires('down')]), t0], [{ type: 'notNow', number: 1 }, t0]], { frequency: fires('down') });
  const reverted = transition(transition(play(empty, [[review(['frequency', fires('down')]), t0 - DAY]], { frequency: fires('down') }), { type: 'apply', number: 1 }, t0 - DAY), { type: 'revert', number: 1 }, t0);
  test.each([['Not now', declined], ['Revert', reverted]])('%s silences the same kind and direction for 14 days', (_, state) => {
    expect(isSuppressed(state, 'frequency', 'down', t0 + suppressionMs - 1)).toBe(true);
    expect(isSuppressed(state, 'frequency', 'down', t0 + suppressionMs)).toBe(false);
    expect(isSuppressed(state, 'frequency', 'up', t0 + 1)).toBe(false);
    expect(isSuppressed(state, 'kcal', 'down', t0 + 1)).toBe(false);
  });
  test('a suppressed candidate is neither proposed nor held; the opposite direction is proposed', () => {
    const same = play(declined, [[review(['frequency', fires('down')]), t0 + 13 * DAY]], { frequency: fires('down') });
    expect([pendingChange(same), same.held]).toEqual([null, []]);
    const opposite = play(declined, [[review(['frequency', fires('up', 5)]), t0 + DAY]], { frequency: fires('up', 5) });
    expect(pendingChange(opposite)).toMatchObject({ direction: 'up', after: 5 });
  });
  test('a held kind that turned to a suppressed direction is dropped when the slot frees', () => {
    const held = play(declined, [[review(['deload', fires(null)], ['frequency', fires('up', 5)]), t0 + DAY]], { deload: fires(null) });
    expect(held.held).toEqual(['frequency']);
    const freed = play(held, [[{ type: 'notNow', number: 2 }, t0 + 2 * DAY]], { frequency: fires('down') });
    expect([pendingChange(freed), freed.held]).toEqual([null, []]);
  });
  test('Deload has no direction: declining it silences Deload only', () => {
    const state = play(empty, [[review(['deload', fires(null)]), t0], [{ type: 'notNow', number: 1 }, t0]], { deload: fires(null) });
    expect(isSuppressed(state, 'deload', null, t0 + 1)).toBe(true);
    expect(isSuppressed(state, 'frequency', 'down', t0 + 1)).toBe(false);
  });
});

test('actions on a change that is no longer current are refused', () => {
  const applied = play(empty, [[review(['frequency', fires()]), t0], [{ type: 'apply', number: 1 }, t0 + 1]], { frequency: fires() });
  expect(applied.changes[0]).toMatchObject({ state: 'applied', appliedAt: t0 + 1, resolvedAt: t0 + 1 });
  expect(() => transition(applied, { type: 'apply', number: 1 }, t0 + 2)).toThrow('notPending');
  expect(() => transition(applied, { type: 'notNow', number: 1 }, t0 + 2)).toThrow('notPending');
  expect(() => transition(empty, { type: 'revert', number: 1 }, t0)).toThrow('notRevertible');
});

test('numbers are never reused, even after an unreadable row', () => {
  const state = play({ ...empty, lastNumber: 7 }, [[review(['frequency', fires()]), t0]], { frequency: fires() });
  expect(pendingChange(state)?.number).toBe(8);
});

describe('revert eligibility (PLAN-8)', () => {
  const change: PlanChangeRecord = {
    number: 1, kind: 'frequency', direction: 'down', state: 'applied', before: 4, after: 3, snapshot: {}, createdAt: t0, resolvedAt: t0, appliedAt: t0, supersededBy: null,
  };
  const version = (number: number, source: PlanVersion['source'], sourceRef: number | null, diff: PlanVersion['diff']) => ({ number, source, sourceRef, diff }) as PlanVersion;
  const applied = version(2, 'Plan Change', 1, { weeklySessionTarget: { from: 4, to: 3 } });
  const kcal = version(3, 'Your edit', null, { kcalTarget: { from: 2300, to: 2200 } });
  const target = version(3, 'Your edit', null, { weeklySessionTarget: { from: 3, to: 5 } });
  test.each<[string, Partial<PlanChangeRecord>, PlanVersion[], number, boolean]>([
    ['just before 7 days', {}, [applied], t0 + revertWindowMs - 1, true],
    ['at 7 days', {}, [applied], t0 + revertWindowMs, false],
    ['a later version changed another field', {}, [kcal, applied], t0 + 1, true],
    ['a later version changed the same field', {}, [target, applied], t0 + 1, false],
    ['a pending change', { state: 'proposed', appliedAt: null, resolvedAt: null }, [], t0 + 1, false],
    ['already reverted', { state: 'reverted' }, [applied], t0 + 1, false],
  ])('%s', (_, patch, versions, now, expected) => {
    expect(isRevertible({ ...change, ...patch }, versions, ['weeklySessionTarget'], now)).toBe(expected);
  });
});
