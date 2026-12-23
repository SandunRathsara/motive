import { chatCopy, setText, type PreviousSet } from './workouts.chat-copy';
import type { SetType } from './workouts.schemas';
import { setLabel, type ActiveSessionContent, type SessionExerciseView, type SessionSetView } from './workouts.session-view';
import { setVariations, type SetValues } from './workouts.variations';
import type { Loadable } from './workouts.view-models';

/**
 * The workout chat (TRN-3): the thread and the one question being asked, derived on every render from the
 * committed session plus a little UI state. Nothing here is stored, so the conversation survives a relaunch,
 * works offline, and reads back the same for a finished session. Pure.
 */

/** Everything a tap in the thread or the dock can mean. */
export type ChatAnswer =
  | { type: 'log'; templateExerciseId: string; setType: SetType; loadKg: number | null; reps: number }
  | { type: 'enter'; templateExerciseId: string; setType: SetType }
  | { type: 'retry' }
  | { type: 'discard' }
  | { type: 'edit'; setId: string }
  | { type: 'save'; setId: string; setType: SetType; loadKg: number | null; reps: number }
  | { type: 'delete'; setId: string }
  | { type: 'choose'; templateExerciseId: string }
  | { type: 'skip'; templateExerciseId: string }
  /** The exercise list; `from` is where its next page starts. */
  | { type: 'browse'; from?: number }
  | { type: 'back' }
  | { type: 'finish' }
  /** Leave a finished session that was being corrected. */
  | { type: 'done' };

export interface ChatTile {
  key: string;
  label: string;
  detail: string | null;
  accessibilityLabel: string;
  answer: ChatAnswer;
}

export interface SetEntryForm {
  /** "Back Squat · Set 2". */
  title: string;
  templateExerciseId: string;
  /** Present when changing a committed set. */
  setId: string | null;
  type: SetType;
  /** Null until a load is chosen (first session, or a warmup with nothing to copy). */
  loadKg: number | null;
  reps: number;
  bodyweight: boolean;
  incrementKg: number;
}

export type DockPrompt =
  /** `primary` is the one large tile; null when no choice is the obvious one. */
  | { kind: 'tiles'; primary: ChatTile | null; tiles: ChatTile[] }
  /** Weight and reps together. Remount per `key` so values never leak between sets. */
  | { kind: 'entry'; key: string; form: SetEntryForm; tiles: ChatTile[] };

export type ChatLine =
  | { kind: 'prompt'; key: string; text: string }
  | { kind: 'answer'; key: string; label: string; text: string; saved: boolean; accessibilityLabel: string; answer: ChatAnswer };

export type ThreadItem =
  | {
    kind: 'exercise'; key: string; exerciseId: string; name: string; prescriptionText: string;
    /** What a collapsed exercise reads as; null for the exercise in progress, which never collapses. */
    collapsedText: string | null;
    startsCollapsed: boolean;
    lines: ChatLine[];
  }
  | { kind: 'rest'; key: string; deadlineMs: number; text: string; overText: string }
  | { kind: 'prompt'; key: string; text: string };

export interface ChatViewModel {
  /** The exercise being asked about, for the pinned header; null when nothing is being asked. */
  current: { name: string; setText: string } | null;
  /** Oldest first; the last item is the current question. */
  thread: ThreadItem[];
  /** The current question, also announced to VoiceOver when it changes. */
  prompt: string;
  dock: DockPrompt;
  /** A set is being committed: the dock stays as it was, disabled, until the commit is known. */
  busy: boolean;
}

export type ActiveSessionViewModel = Loadable<ActiveSessionContent & { chat: ChatViewModel }>;

/** The set being committed, or one whose commit failed (DATA-2: kept with its values until saved or dropped). */
export interface PendingSet extends SetValues { templateExerciseId: string; setType: SetType; status: 'saving' | 'failed' }

/** What the user opened instead of the current question. */
export type ChatFocus =
  | { kind: 'browse'; from?: number }
  | { kind: 'enter'; templateExerciseId: string; setType: SetType }
  | { kind: 'edit'; setId: string };

/** UI-only state: losing any of it on relaunch only means the question is asked again. */
export interface ChatUiState {
  chosenExerciseId: string | null;
  skippedIds: readonly string[];
  focus: ChatFocus | null;
  pending: PendingSet | null;
}

const EPSILON = 1e-9;
const lastOf = (sets: readonly SessionSetView[], type: SetType) => sets.filter((set) => set.type === type).at(-1) ?? null;
/** An exercise with nothing logged yet sorts after every logged one. */
const latestCommit = ({ sets }: SessionExerciseView) => (sets.length > 0 ? Math.max(...sets.map((set) => set.committedAt)) : Infinity);

/** The exercise the user chose; otherwise the one logged most recently; otherwise the first in the plan. */
export function currentExercise(exercises: readonly SessionExerciseView[], chosenId: string | null): SessionExerciseView | null {
  const chosen = exercises.find((exercise) => exercise.templateExerciseId === chosenId);
  if (chosen) return chosen;
  const started = exercises.filter((exercise) => exercise.sets.length > 0);
  if (started.length === 0) return exercises[0] ?? null;
  return started.reduce((latest, exercise) => (latestCommit(exercise) > latestCommit(latest) ? exercise : latest));
}

/**
 * Every other exercise: the unfinished ones first, in plan order starting after the current one, then the finished
 * ones. With none in progress (a finished session), simply the plan's order.
 */
function otherExercises(exercises: readonly SessionExerciseView[], current: SessionExerciseView | null): readonly SessionExerciseView[] {
  if (!current) return exercises;
  const position = exercises.indexOf(current);
  const others = [...exercises.slice(position + 1), ...exercises.slice(0, position)];
  return [...others.filter((exercise) => !exercise.complete), ...others.filter((exercise) => exercise.complete)];
}

/** The next unfinished exercise, leaving out skipped ones. */
function plannedNext(exercises: readonly SessionExerciseView[], current: SessionExerciseView, skippedIds: readonly string[]) {
  return otherExercises(exercises, current)
    .find((exercise) => !exercise.complete && !skippedIds.includes(exercise.templateExerciseId)) ?? null;
}

/** The next working set: the Recommended Set, or without one the bottom of the range at the load already in use (TRN-3). */
function suggest(exercise: SessionExerciseView, before: readonly SessionSetView[]): SetValues & { recommended: boolean } {
  const previous = lastOf(before, 'working');
  const recommended = exercise.recommendedSets?.[before.filter((set) => set.type === 'working').length];
  if (recommended) return { ...recommended, recommended: true };
  return { loadKg: exercise.bodyweight ? null : previous?.loadKg ?? null, reps: exercise.repRange.min, recommended: false };
}

function describePrevious(exercise: SessionExerciseView, before: readonly SessionSetView[]): PreviousSet {
  const previous = before.at(-1);
  if (!previous) return 'none';
  if (previous.type === 'warmup') return 'warmup';
  const target = suggest(exercise, before.slice(0, -1));
  const load = previous.loadKg ?? 0;
  const targetLoad = target.loadKg ?? load;
  if (previous.reps >= exercise.repRange.max && load >= targetLoad - EPSILON) return 'top';
  if (previous.reps < target.reps && load <= targetLoad + EPSILON) return 'under';
  return 'logged';
}

const needsWeight = (exercise: SessionExerciseView, target: SetValues) => !exercise.bodyweight && target.loadKg === null;

/** The question a set answers, given the sets logged before it. Used live and to replay the thread. */
function questionFor(exercise: SessionExerciseView, type: SetType, before: readonly SessionSetView[]): string {
  const label = setLabel(type, before, exercise.workingSets);
  if (type === 'warmup') return chatCopy.warmup(label);
  const number = before.filter((set) => set.type === 'working').length + 1;
  if (number > exercise.workingSets) return chatCopy.enterSet(label);
  const target = suggest(exercise, before);
  const previous = describePrevious(exercise, before);
  if (needsWeight(exercise, target)) return chatCopy.startingWeight(previous);
  return chatCopy.set({ number, total: exercise.workingSets, reps: target.reps, previous, reason: number === 1 ? exercise.reasonLine : null });
}

const tile = (key: string, label: string, answer: ChatAnswer, detail: string | null = null, accessibilityLabel = label): ChatTile =>
  ({ key, label, detail, accessibilityLabel, answer });

// ---- Thread ----

function exerciseItem(exercise: SessionExerciseView, { active, isCurrent, pending }: {
  active: boolean; isCurrent: boolean; pending: PendingSet | null;
}): ThreadItem {
  const id = exercise.templateExerciseId;
  const lines = exercise.sets.flatMap((set, index): ChatLine[] => [
    { kind: 'prompt', key: `${set.id}:question`, text: questionFor(exercise, set.type, exercise.sets.slice(0, index)) },
    {
      kind: 'answer', key: set.id, label: set.label, text: setText(set.loadKg, set.reps), saved: true,
      accessibilityLabel: chatCopy.answerLabel(set.label, set.loadKg, set.reps, true), answer: { type: 'edit', setId: set.id },
    },
  ]);
  if (pending) {
    const label = setLabel(pending.setType, exercise.sets, exercise.workingSets);
    lines.push(
      { kind: 'prompt', key: `${id}:failed-question`, text: questionFor(exercise, pending.setType, exercise.sets) },
      {
        kind: 'answer', key: `${id}:failed`, label, text: setText(pending.loadKg, pending.reps), saved: false,
        accessibilityLabel: chatCopy.answerLabel(label, pending.loadKg, pending.reps, false),
        answer: { type: 'enter', templateExerciseId: id, setType: pending.setType },
      },
    );
  }
  return {
    kind: 'exercise', key: id, exerciseId: exercise.exerciseId, name: exercise.name, prescriptionText: exercise.prescriptionText,
    collapsedText: isCurrent ? null : exercise.complete ? chatCopy.collapsed(exercise.setsText) : exercise.progressText,
    startsCollapsed: active && !isCurrent && exercise.complete && !pending,
    lines,
  };
}

function buildThread(session: ActiveSessionContent, current: SessionExerciseView | null, pending: PendingSet | null, prompt: string): ThreadItem[] {
  const failed = pending?.status === 'failed' ? pending : null;
  const items = session.exercises
    .filter((exercise) => exercise === current || exercise.sets.length > 0 || exercise.templateExerciseId === failed?.templateExerciseId)
    // The conversation order: each exercise where it was last logged, the one in progress at the end.
    .sort((a, b) => Number(a === current) - Number(b === current) || latestCommit(a) - latestCommit(b))
    .map((exercise) => exerciseItem(exercise, {
      active: session.active, isCurrent: exercise === current,
      pending: exercise.templateExerciseId === failed?.templateExerciseId ? failed : null,
    }));
  if (session.active && session.rest) {
    const { deadlineMs, durationSeconds } = session.rest;
    items.push({ kind: 'rest', key: 'rest', deadlineMs, text: chatCopy.rest(durationSeconds), overText: chatCopy.restOver });
  }
  return [...items, { kind: 'prompt', key: 'now', text: prompt }];
}

// ---- The current question ----

interface Question { prompt: string; dock: DockPrompt }

const logTile = (key: string, exercise: SessionExerciseView, { loadKg, reps }: SetValues, detail: string) =>
  tile(key, setText(loadKg, reps), { type: 'log', templateExerciseId: exercise.templateExerciseId, setType: 'working', loadKg, reps }, detail, chatCopy.logSet(loadKg, reps));
const enterTile = (exercise: SessionExerciseView, setType: SetType, label: string) =>
  tile(`enter-${setType}`, label, { type: 'enter', templateExerciseId: exercise.templateExerciseId, setType });
const backTile = tile('back', chatCopy.back, { type: 'back' });

function entry(exercise: SessionExerciseView, key: string, values: Pick<SetEntryForm, 'setId' | 'type' | 'loadKg' | 'reps'>, label: string, tiles: ChatTile[]): DockPrompt {
  const { templateExerciseId, bodyweight, incrementKg } = exercise;
  return { kind: 'entry', key, tiles, form: { title: `${exercise.name} · ${label}`, templateExerciseId, bodyweight, incrementKg, ...values } };
}

/** "Something else", a warmup, an extra set or one added after the finish: weight and reps, starting from the closest known values. */
function askForEntry(exercise: SessionExerciseView, type: SetType, pending: PendingSet | null, active: boolean): Question {
  const before = exercise.sets;
  const label = setLabel(type, before, exercise.workingSets);
  const kept = pending?.templateExerciseId === exercise.templateExerciseId && pending.setType === type ? pending : null;
  // Warmups get no recommendation (TRN-4) and extra sets have none, so both start from the last one of their kind.
  const previous = type === 'warmup' || exercise.complete ? lastOf(before, type) : null;
  const { loadKg, reps } = kept ?? previous
    ?? (type === 'warmup' ? { loadKg: null, reps: exercise.repRange.min } : suggest(exercise, before));
  // A finished session has no set question to offer the warmup beside. Not while a failed set keeps its values (DATA-2).
  const warmup = !active && type === 'working' && pending?.status !== 'failed' ? [enterTile(exercise, 'warmup', chatCopy.warmupInstead)] : [];
  return {
    prompt: type === 'warmup' ? chatCopy.warmup(label) : chatCopy.enterSet(label),
    dock: entry(exercise, `enter:${exercise.templateExerciseId}:${type}`, { setId: null, type, loadKg, reps }, label, [...warmup, backTile]),
  };
}

function askForSet(exercise: SessionExerciseView): Question {
  const { sets } = exercise;
  const prompt = questionFor(exercise, 'working', sets);
  const target = suggest(exercise, sets);
  const previousSet = lastOf(sets, 'working');
  const slot = sets.filter((set) => set.type === 'working').length;
  const warmup = slot === 0 ? [enterTile(exercise, 'warmup', chatCopy.warmupTile(sets.length > 0))] : [];
  if (needsWeight(exercise, target)) {
    return {
      prompt,
      dock: entry(exercise, `start:${exercise.templateExerciseId}`, { setId: null, type: 'working', loadKg: null, reps: target.reps },
        setLabel('working', sets, exercise.workingSets), warmup),
    };
  }
  const variations = setVariations({
    suggested: target, lastSession: exercise.lastSets[slot] ?? null, previousSet, incrementKg: exercise.incrementKg,
    // The warmup offer takes one variation's place, so the dock never grows past six choices.
    limit: 4 - warmup.length,
  });
  return {
    prompt,
    dock: {
      kind: 'tiles',
      primary: logTile('suggested', exercise, target, chatCopy.suggestedDetail(target.recommended)),
      tiles: [
        ...variations.map((variation) => logTile(`${variation.loadKg ?? 'bodyweight'}x${variation.reps}`, exercise, variation,
          chatCopy.variationDetail(variation.reason, previousSet?.label ?? null))),
        ...warmup,
        enterTile(exercise, 'working', chatCopy.somethingElse),
      ],
    },
  };
}

function askWhatNext(session: ActiveSessionContent, current: SessionExerciseView | null, skippedIds: readonly string[]): Question {
  const previous = current ? describePrevious(current, current.sets) : 'none';
  const extra = current ? [enterTile(current, 'working', chatCopy.extraSet)] : [];
  const next = current && plannedNext(session.exercises, current, skippedIds);
  if (current && next) {
    const id = next.templateExerciseId;
    return {
      prompt: chatCopy.nextExercise(previous, current.name, next.name),
      dock: {
        kind: 'tiles',
        primary: tile('next', next.name, { type: 'choose', templateExerciseId: id }, next.sets.length > 0 ? next.progressText : next.prescriptionText),
        tiles: [
          ...(session.exercises.length > 2 ? [tile('browse', chatCopy.differentExercise, { type: 'browse' })] : []),
          tile('skip', chatCopy.skipExercise(next.name), { type: 'skip', templateExerciseId: id }),
          ...extra,
        ],
      },
    };
  }
  const unfinished = session.exercises.filter((exercise) => !exercise.complete);
  const goBack = unfinished.length === 0 ? []
    : [unfinished.length === 1
      ? tile('go-back', chatCopy.goBackTo(unfinished[0].name), { type: 'choose', templateExerciseId: unfinished[0].templateExerciseId }, unfinished[0].progressText)
      : tile('go-back', chatCopy.goBackToOne, { type: 'browse' })];
  return {
    prompt: chatCopy.finish({ previous, unfinished: unfinished.length, logged: session.loggedWorkingSets, planned: session.prescribedWorkingSets }),
    dock: { kind: 'tiles', primary: tile('finish', chatCopy.finishTile, { type: 'finish' }), tiles: [...goBack, ...extra] },
  };
}

/** Exercises per page of the list when they don't all fit: with More exercises and Back that is five choices (UX-11). */
const browsePageSize = 3;

function askWhichExercise(session: ActiveSessionContent, current: SessionExerciseView | null, from: number): Question {
  const left = otherExercises(session.exercises, current).slice(from);
  const more = left.length > browsePageSize + 1;
  return {
    prompt: from === 0 ? chatCopy.browse : chatCopy.browseMore,
    dock: {
      kind: 'tiles', primary: null,
      tiles: [
        ...(more ? left.slice(0, browsePageSize) : left).map((exercise) => tile(exercise.templateExerciseId, exercise.name,
          // Adding to a finished session goes straight to weight and reps: no exercise is in progress there.
          session.active ? { type: 'choose', templateExerciseId: exercise.templateExerciseId }
            : { type: 'enter', templateExerciseId: exercise.templateExerciseId, setType: 'working' },
          exercise.complete ? chatCopy.exerciseDone : exercise.progressText)),
        ...(more ? [tile('more', chatCopy.moreExercises, { type: 'browse', from: from + browsePageSize })] : []),
        from === 0 ? backTile : tile('back', chatCopy.back, { type: 'browse', from: from - browsePageSize }),
      ],
    },
  };
}

function ask(session: ActiveSessionContent, current: SessionExerciseView | null, { focus, pending, skippedIds }: ChatUiState): Question {
  if (focus?.kind === 'edit') {
    for (const exercise of session.exercises) {
      const set = exercise.sets.find((candidate) => candidate.id === focus.setId);
      if (set) {
        return {
          prompt: chatCopy.editSet(set.label),
          dock: entry(exercise, `edit:${set.id}`, { setId: set.id, type: set.type, loadKg: set.loadKg, reps: set.reps }, set.label, [backTile]),
        };
      }
    }
  }
  if (focus?.kind === 'browse') return askWhichExercise(session, current, focus.from ?? 0);
  if (focus?.kind === 'enter') {
    const exercise = session.exercises.find((candidate) => candidate.templateExerciseId === focus.templateExerciseId);
    if (exercise) return askForEntry(exercise, focus.setType, pending, session.active);
  }
  if (pending?.status === 'failed') {
    const { templateExerciseId, setType, loadKg, reps } = pending;
    const exercise = session.exercises.find((candidate) => candidate.templateExerciseId === templateExerciseId);
    return {
      prompt: chatCopy.notSaved(exercise?.name ?? '', setLabel(setType, exercise?.sets ?? [], exercise?.workingSets ?? 0)),
      dock: {
        kind: 'tiles',
        primary: tile('retry', chatCopy.retry, { type: 'retry' }, setText(loadKg, reps), chatCopy.retryLabel(loadKg, reps)),
        tiles: [tile('change', chatCopy.change, { type: 'enter', templateExerciseId, setType }), tile('discard', chatCopy.discard, { type: 'discard' })],
      },
    };
  }
  if (!session.active) {
    return {
      prompt: chatCopy.correcting,
      dock: { kind: 'tiles', primary: tile('done', chatCopy.done, { type: 'done' }), tiles: [tile('add-set', chatCopy.addSet, { type: 'browse' })] },
    };
  }
  return current && !current.complete ? askForSet(current) : askWhatNext(session, current, skippedIds);
}

export function buildChat(session: ActiveSessionContent, ui: ChatUiState): ChatViewModel {
  const current = session.active ? currentExercise(session.exercises, ui.chosenExerciseId) : null;
  const { prompt, dock } = ask(session, current, ui);
  return {
    current: current && {
      name: current.name,
      setText: current.complete ? chatCopy.setCounterDone
        : chatCopy.setCounter(current.sets.filter((set) => set.type === 'working').length + 1, current.workingSets),
    },
    thread: buildThread(session, current, ui.pending, prompt),
    prompt, dock, busy: ui.pending?.status === 'saving',
  };
}
