import { formatKg, formatNumber, formatReps, plural, spokenSet } from './workouts.format';
import type { VariationReason } from './workouts.variations';

/**
 * Every prompt, acknowledgement and tile text of the workout chat, in one place. Short and plain: no
 * exclamation marks, no pep talk, no judgment on a missed target, and never pretending to be a person.
 * Wording varies only with the situation, so the same record always reads the same.
 */

/** What the set before this question was, which decides the acknowledgement folded into it. */
export type PreviousSet = 'none' | 'warmup' | 'top' | 'under' | 'logged';

const acknowledgement: Record<PreviousSet, string | null> = {
  none: null, warmup: 'Warmup logged.', top: 'Top of the range.', under: 'Logged.', logged: 'Got it.',
};

const sentences = (...parts: (string | null)[]) => parts.filter(Boolean).join(' ');
const signed = (value: number, unit: string) => `${value > 0 ? '+' : '−'}${unit}`;

/** "60 kg × 9", or "9 reps" for a reps-only set. */
export const setText = (loadKg: number | null, reps: number) =>
  (loadKg === null ? formatReps(reps) : `${formatKg(loadKg)} × ${formatNumber(reps)}`);

export const chatCopy = {
  // ---- Questions ----
  set({ number, total, reps, previous, reason }: {
    number: number; total: number; reps: number; previous: PreviousSet; reason: string | null;
  }): string {
    const lead = sentences(acknowledgement[previous], reason && `${reason}.`);
    const name = number === total && total > 1 ? 'Last set' : `Set ${number}`;
    return lead ? `${lead} ${name}, go for ${reps}?` : `${name}. Go for ${reps}?`;
  },
  startingWeight: (previous: PreviousSet) => sentences(acknowledgement[previous], 'What weight are you starting with?'),
  warmup: (label: string) => `${label}. What did you do?`,
  enterSet: (label: string) => `${label}. What did you do?`,
  editSet: (label: string) => `What should I change on ${label.toLowerCase()}?`,
  notSaved: (exercise: string, label: string) =>
    `${exercise}, ${label.toLowerCase()} isn’t saved. I kept your numbers: try again, change them, or don’t log it.`,
  nextExercise: (previous: PreviousSet, done: string, next: string) => sentences(acknowledgement[previous], `${done} is done.`, `${next} next?`),
  browse: 'Which exercise?',
  browseMore: 'Or one of these?',
  finish({ previous, unfinished, logged, planned }: { previous: PreviousSet; unfinished: number; logged: number; planned: number }): string {
    return sentences(
      acknowledgement[previous],
      unfinished === 0 ? 'That’s everything planned.'
        : `That’s the last one for now. ${plural(unfinished, 'exercise')} still ${unfinished === 1 ? 'has' : 'have'} sets left.`,
      `${logged} of ${planned} sets logged.`,
    );
  },
  correcting: 'This session is finished. Tap a set to change it, or add one.',

  // ---- Tiles ----
  logSet: (loadKg: number | null, reps: number) => `Log ${spokenSet(loadKg, reps)}`,
  suggestedDetail: (recommended: boolean) => (recommended ? 'Recommended' : 'Bottom of your range'),
  variationDetail(reason: VariationReason, previousLabel: string | null): string {
    switch (reason.kind) {
      case 'last-session': return 'Last session';
      case 'previous-set': return `Same as ${previousLabel?.toLowerCase() ?? 'before'}`;
      case 'reps': return signed(reason.delta, formatReps(Math.abs(reason.delta)));
      case 'load': return signed(reason.deltaKg, formatKg(Math.abs(reason.deltaKg)));
    }
  },
  somethingElse: 'Something else',
  warmupTile: (alreadyWarm: boolean) => (alreadyWarm ? 'Another warmup' : 'Warm up first'),
  differentExercise: 'A different exercise',
  moreExercises: 'More exercises',
  skipExercise: (name: string) => `Skip ${name} for now`,
  extraSet: 'Extra set',
  addSet: 'Add a set',
  warmupInstead: 'A warmup instead',
  done: 'Done',
  goBackTo: (name: string) => `Back to ${name}`,
  goBackToOne: 'Back to an unfinished exercise',
  finishTile: 'Finish session',
  retry: 'Try again',
  retryLabel: (loadKg: number | null, reps: number) => `Try again. Log ${spokenSet(loadKg, reps)}`,
  change: 'Change it',
  discard: 'Don’t log it',
  back: 'Back',
  exerciseDone: 'Done',

  // ---- Thread ----
  setCounter: (number: number, total: number) => `Set ${number} of ${total}`,
  setCounterDone: 'Sets done',
  collapsed: (sets: string) => `Done: ${sets}`,
  answerLabel: (label: string, loadKg: number | null, reps: number, saved: boolean) =>
    `${label}, ${spokenSet(loadKg, reps)}, ${saved ? 'saved' : 'not saved'}`,
  rest: (seconds: number) => `Rest for ${formatNumber(seconds)} s, or go when you’re ready.`,
  restOver: 'Rest is over.',
};
