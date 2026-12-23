import { buildChat, type ChatUiState, type ChatViewModel, type DockPrompt, type PendingSet, type ThreadItem } from './workouts.chat';
import { chatCopy } from './workouts.chat-copy';
import type { SetEntry } from './workouts.schemas';
import { buildActiveSession, type RestState } from './workouts.session-view';
import { detail, entry, history, idle, pushUp, squat } from './workouts.test-kit';

/** Recommends 80 × 9, 80 × 9, 80 × 8 for Back Squat; Push-up has no history. */
const lastWeek = [history([[80, 8], [80, 8], [80, 7]])];
const squats = (...sets: [number, number][]) => sets.map(([loadKg, reps], index) => entry(`s${index + 1}`, squat, index, loadKg, reps));
const threeSquats = squats([80, 9], [80, 9], [80, 8]);

function chat(sets: SetEntry[] = [], ui: Partial<ChatUiState> = {}, options: { first?: boolean; ended?: boolean; rest?: RestState } = {}): ChatViewModel {
  const session = buildActiveSession(detail({ squatHistory: options.first ? [] : lastWeek, sets, ended: options.ended }), options.rest ?? null);
  return buildChat(session, { ...idle, ...ui });
}
const tilesOf = (dock: DockPrompt | null) => {
  if (dock?.kind !== 'tiles') throw new Error('expected tiles');
  return { primary: dock.primary, tiles: dock.tiles };
};
const formOf = (dock: DockPrompt | null) => {
  if (dock?.kind !== 'entry') throw new Error('expected entry');
  return dock.form;
};
const labels = (dock: DockPrompt | null) => tilesOf(dock).tiles.map((tile) => tile.label);
const exercise = (view: ChatViewModel, name: string) => {
  const item = view.thread.find((candidate): candidate is Extract<ThreadItem, { kind: 'exercise' }> => candidate.kind === 'exercise' && candidate.name === name);
  if (!item) throw new Error(`no ${name} in the thread`);
  return item;
};

describe('asking for a set', () => {
  test('one tap logs the Recommended Set; the likely variations are smaller tiles', () => {
    const { prompt, dock, current } = chat();
    expect(prompt).toBe('Set 1. Go for 9?');
    expect(current).toEqual({ name: 'Back Squat', setText: 'Set 1 of 3' });
    expect(tilesOf(dock).primary).toEqual({
      key: 'suggested', label: '80 kg × 9', detail: 'Recommended', accessibilityLabel: 'Log 80 kilograms for 9 reps',
      answer: { type: 'log', templateExerciseId: 'sq', setType: 'working', loadKg: 80, reps: 9 },
    });
    expect(tilesOf(dock).tiles.map((tile) => [tile.label, tile.detail])).toEqual([
      ['80 kg × 8', 'Last session'], ['80 kg × 10', '+1 rep'], ['82.5 kg × 9', '+2.5 kg'], ['Warm up first', null], ['Something else', null],
    ]);
  });

  test('after the first set, the warmup offer gives way to a fourth variation', () => {
    expect(tilesOf(chat(squats([82.5, 7])).dock).tiles.map((tile) => [tile.label, tile.detail])).toEqual([
      ['80 kg × 8', 'Last session'], ['82.5 kg × 7', 'Same as set 1'], ['80 kg × 10', '+1 rep'], ['82.5 kg × 9', '+2.5 kg'], ['Something else', null],
    ]);
  });

  test.each<[string, SetEntry[], string]>([
    ['as suggested', squats([80, 9]), 'Got it. Set 2, go for 9?'],
    ['top of the range', squats([80, 10]), 'Top of the range. Set 2, go for 9?'],
    ['below the target', squats([80, 7]), 'Logged. Set 2, go for 9?'],
    ['fewer reps at a heavier load is not below the target', squats([82.5, 8]), 'Got it. Set 2, go for 9?'],
    ['the last set', squats([80, 9], [80, 9]), 'Got it. Last set, go for 8?'],
    ['a warmup', [entry('w', squat, 0, 40, 10, 'warmup')], 'Warmup logged. Set 1, go for 9?'],
    ['the final planned set', threeSquats, 'Got it. Back Squat is done. Push-up next?'],
  ])('the acknowledgement is folded into the next prompt: %s', (_name, sets, prompt) => {
    expect(chat(sets).prompt).toBe(prompt);
  });

  test('a first session asks for the starting weight at the bottom of the range, then carries it forward (TRN-3)', () => {
    const first = chat([], {}, { first: true });
    expect(first.prompt).toBe('What weight are you starting with?');
    expect(formOf(first.dock)).toMatchObject({ title: 'Back Squat · Set 1', setId: null, type: 'working', loadKg: null, reps: 6, incrementKg: 2.5 });
    expect(first.dock?.tiles.map((tile) => tile.label)).toEqual(['Warm up first']);
    const second = chat(squats([60, 6]), {}, { first: true });
    expect(second.prompt).toBe('Got it. Set 2, go for 6?');
    expect(tilesOf(second.dock).primary).toMatchObject({ label: '60 kg × 6', detail: 'Bottom of your range' });
  });

  test('a bodyweight exercise asks for reps only', () => {
    const { prompt, dock } = chat([], { chosenExerciseId: 'pu' });
    expect(prompt).toBe('Set 1. Go for 8?');
    expect(tilesOf(dock).primary).toMatchObject({ label: '8 reps', accessibilityLabel: 'Log 8 reps', answer: { loadKg: null, reps: 8 } });
    expect(labels(dock)).toEqual(['7 reps', '9 reps', 'Warm up first', 'Something else']);
  });

  test('a Load Reset gives its reason with the first set only', () => {
    const failing = [history([[100, 5], [100, 5], [100, 5]]), { ...history([[100, 5], [100, 5], [100, 5]]), id: 'older' }];
    const ask = (sets: SetEntry[]) => buildChat(buildActiveSession(detail({ squatHistory: failing, sets }), null), idle).prompt;
    expect(ask([])).toBe('Reset after 2 sessions under 6 reps. Set 1, go for 6?');
    expect(ask(squats([90, 6]))).toBe('Got it. Set 2, go for 6?');
  });
});

describe('weight and reps together', () => {
  test('"Something else" starts from the suggestion', () => {
    const { prompt, dock } = chat(squats([80, 9]), { focus: { kind: 'enter', templateExerciseId: 'sq', setType: 'working' } });
    expect(prompt).toBe('Set 2. What did you do?');
    expect(formOf(dock)).toMatchObject({ title: 'Back Squat · Set 2', loadKg: 80, reps: 9, setId: null });
    expect(dock?.tiles.map((tile) => tile.answer)).toEqual([{ type: 'back' }]);
  });

  test('a warmup gets no recommendation (TRN-4); a second one starts from the first', () => {
    const focus = { kind: 'enter', templateExerciseId: 'sq', setType: 'warmup' } as const;
    expect(formOf(chat([], { focus }).dock)).toMatchObject({ title: 'Back Squat · Warmup 1', type: 'warmup', loadKg: null, reps: 6 });
    const warm = [entry('w', squat, 0, 40, 10, 'warmup')];
    expect(formOf(chat(warm, { focus }).dock)).toMatchObject({ title: 'Back Squat · Warmup 2', loadKg: 40, reps: 10 });
    expect(labels(chat(warm).dock)).toContain('Another warmup');
  });

  test('an extra set starts from the last one', () => {
    const { dock } = chat(threeSquats, { focus: { kind: 'enter', templateExerciseId: 'sq', setType: 'working' } });
    expect(formOf(dock)).toMatchObject({ title: 'Back Squat · Extra set', loadKg: 80, reps: 8 });
  });

  test('changing a logged set opens just that set; one deleted meanwhile falls back to the question', () => {
    const { prompt, dock } = chat(threeSquats, { focus: { kind: 'edit', setId: 's2' } });
    expect(prompt).toBe('What should I change on set 2?');
    expect(formOf(dock)).toMatchObject({ setId: 's2', loadKg: 80, reps: 9, type: 'working' });
    expect(chat(squats([80, 9]), { focus: { kind: 'edit', setId: 'gone' } }).prompt).toBe('Got it. Set 2, go for 9?');
  });
});

describe('saving (DATA-2)', () => {
  const pending = (status: PendingSet['status']): PendingSet => ({ templateExerciseId: 'sq', setType: 'working', loadKg: 82.5, reps: 7, status });

  test('while saving, the question stays put and nothing reads as answered', () => {
    const view = chat([], { pending: pending('saving') });
    expect(view.busy).toBe(true);
    expect(view.prompt).toBe('Set 1. Go for 9?');
    expect(exercise(view, 'Back Squat').lines).toEqual([]);
  });

  test('a failed set keeps its values in a Not saved bubble with Try again and Change it', () => {
    const view = chat([], { pending: pending('failed') });
    expect(exercise(view, 'Back Squat').lines.at(-1)).toMatchObject({
      kind: 'answer', label: 'Set 1', text: '82.5 kg × 7', saved: false, accessibilityLabel: 'Set 1, 82.5 kilograms for 7 reps, not saved',
    });
    expect(tilesOf(view.dock).primary).toMatchObject({ label: 'Try again', detail: '82.5 kg × 7', answer: { type: 'retry' } });
    expect(labels(view.dock)).toEqual(['Change it', 'Don’t log it']);
    expect(view.prompt).toBe('Back Squat, set 1 isn’t saved. I kept your numbers: try again, change them, or don’t log it.');
    const change = chat([], { pending: pending('failed'), focus: { kind: 'enter', templateExerciseId: 'sq', setType: 'working' } });
    expect(formOf(change.dock)).toMatchObject({ loadKg: 82.5, reps: 7 });
  });
});

describe('moving on', () => {
  test('after an exercise: the planned next one, skip it, or an extra set', () => {
    const { dock, current } = chat(threeSquats);
    expect(current).toEqual({ name: 'Back Squat', setText: 'Sets done' });
    expect(tilesOf(dock).primary).toMatchObject({ label: 'Push-up', detail: '2 × 8–15', answer: { type: 'choose', templateExerciseId: 'pu' } });
    expect(labels(dock)).toEqual(['Skip Push-up for now', 'Extra set']);
  });

  test('skipping leads on to the end, with a way back to what is unfinished', () => {
    const { prompt, dock } = chat(threeSquats, { skippedIds: ['pu'] });
    expect(prompt).toBe('Got it. That’s the last one for now. 1 exercise still has sets left. 3 of 5 sets logged.');
    expect(tilesOf(dock).primary).toMatchObject({ label: 'Finish session', answer: { type: 'finish' } });
    expect(labels(dock)).toEqual(['Back to Push-up', 'Extra set']);
  });

  test('after the last planned set, Finish is the primary answer', () => {
    const sets = [...threeSquats, entry('p1', pushUp, 3, null, 8), entry('p2', pushUp, 4, null, 8)];
    const { prompt, dock } = chat(sets);
    expect(prompt).toBe('Got it. That’s everything planned. 5 of 5 sets logged.');
    expect(tilesOf(dock).primary).toMatchObject({ answer: { type: 'finish' } });
    expect(labels(dock)).toEqual(['Extra set']);
  });

  test('the exercise list offers every other exercise with its progress, and a way back', () => {
    const { dock } = chat(squats([80, 9]), { focus: { kind: 'browse' } });
    expect(tilesOf(dock).primary).toBeNull();
    expect(tilesOf(dock).tiles.map((tile) => [tile.label, tile.detail])).toEqual([['Push-up', '0 of 2 sets'], ['Back', null]]);
  });

  test('a long list pages three at a time, unfinished first, and never shows more than five choices (UX-11)', () => {
    const page = (names: string[], from?: number) => {
      const input = detail();
      const [template] = input.exercises;
      input.exercises = names.map((id) => {
        const templateExercise = { ...squat, id, exerciseId: id };
        return { ...template, templateExercise, exercise: null, sets: id === 'D' ? [0, 1, 2].map((index) => entry(`d${index}`, templateExercise, index, 80, 8)) : [] };
      });
      return buildChat(buildActiveSession(input, null), { ...idle, chosenExerciseId: 'C', focus: { kind: 'browse', from } });
    };
    const seven = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    expect(labels(page(seven).dock)).toEqual(['E', 'F', 'G', 'More exercises', 'Back']);
    expect(tilesOf(page(seven).dock).tiles.slice(-2).map((tile) => tile.answer)).toEqual([{ type: 'browse', from: 3 }, { type: 'back' }]);
    expect(page(seven, 3).prompt).toBe('Or one of these?');
    expect(labels(page(seven, 3).dock)).toEqual(['A', 'B', 'D', 'Back']);
    expect(tilesOf(page(seven, 3).dock).tiles.at(-1)?.answer).toEqual({ type: 'browse', from: 0 });
    // Four others and Back fit, so nothing hides behind More exercises.
    expect(labels(page(seven.slice(0, 5)).dock)).toEqual(['E', 'A', 'B', 'D', 'Back']);
  });

  test('with nothing chosen (a relaunch), it picks up at the exercise logged most recently', () => {
    const sets = [...squats([80, 9]), entry('p1', pushUp, 5, null, 8)];
    expect(chat(sets).current).toEqual({ name: 'Push-up', setText: 'Set 2 of 2' });
    expect(chat(sets, { chosenExerciseId: 'sq' }).current?.name).toBe('Back Squat');
  });
});

describe('the thread', () => {
  test('replays each question with its answer, then the rest, then the current question', () => {
    const rest = { deadlineMs: 5, durationSeconds: 90 };
    const view = chat(squats([80, 10], [80, 7]), {}, { rest });
    expect(view.thread.map((item) => item.kind)).toEqual(['exercise', 'rest', 'prompt']);
    expect(exercise(view, 'Back Squat').lines.map((line) => line.text)).toEqual([
      'Set 1. Go for 9?', '80 kg × 10', 'Top of the range. Set 2, go for 9?', '80 kg × 7',
    ]);
    expect(view.thread[1]).toMatchObject({ deadlineMs: 5, text: 'Rest for 90 s, or go when you’re ready.' });
    expect(view.thread.at(-1)).toMatchObject({ text: view.prompt });
  });

  test('editing an earlier set leaves the later answers as logged', () => {
    const answers = (sets: SetEntry[]) => exercise(chat(sets), 'Back Squat').lines.flatMap((line) => (line.kind === 'answer' ? [line.text] : []));
    expect(answers(squats([80, 9], [80, 9]))).toEqual(['80 kg × 9', '80 kg × 9']);
    expect(answers(squats([70, 5], [80, 9]))).toEqual(['70 kg × 5', '80 kg × 9']);
  });

  test('the exercise in progress is last and open; a finished one folds to its sets', () => {
    const view = chat(threeSquats, { chosenExerciseId: 'pu' });
    expect(view.thread.map((item) => (item.kind === 'exercise' ? item.name : item.kind))).toEqual(['Back Squat', 'Push-up', 'prompt']);
    expect(exercise(view, 'Back Squat')).toMatchObject({ collapsedText: 'Done: 80 × 9, 80 × 9, 80 × 8', startsCollapsed: true });
    expect(exercise(view, 'Push-up')).toMatchObject({ collapsedText: null, startsCollapsed: false, lines: [] });
  });

  test('a finished session reads back as the same conversation, open, offering Done and Add a set (G9)', () => {
    const rest = { deadlineMs: 5, durationSeconds: 90 };
    const live = chat(threeSquats);
    const finished = chat(threeSquats, {}, { ended: true, rest });
    expect(exercise(finished, 'Back Squat').lines).toEqual(exercise(live, 'Back Squat').lines);
    expect(finished).toMatchObject({ current: null, prompt: chatCopy.correcting });
    expect(tilesOf(finished.dock).primary).toMatchObject({ label: 'Done', answer: { type: 'done' } });
    expect(tilesOf(finished.dock).tiles.map((tile) => [tile.label, tile.answer])).toEqual([['Add a set', { type: 'browse' }]]);
    expect(finished.thread.map((item) => item.kind)).toEqual(['exercise', 'prompt']);
    expect(exercise(finished, 'Back Squat').startsCollapsed).toBe(false);
    expect(formOf(chat(threeSquats, { focus: { kind: 'edit', setId: 's1' } }, { ended: true }).dock)).toMatchObject({ setId: 's1' });
  });
});

describe('adding a set to a finished session (TRN-9)', () => {
  const add = (templateExerciseId: string, setType: 'working' | 'warmup', ui: Partial<ChatUiState> = {}) =>
    chat(squats([80, 9]), { focus: { kind: 'enter', templateExerciseId, setType }, ...ui }, { ended: true });

  test('every exercise of the session is offered, straight to weight and reps', () => {
    const { prompt, dock } = chat(threeSquats, { focus: { kind: 'browse' } }, { ended: true });
    expect(prompt).toBe('Which exercise?');
    expect(tilesOf(dock).tiles.map((tile) => [tile.label, tile.detail, tile.answer])).toEqual([
      ['Back Squat', 'Done', { type: 'enter', templateExerciseId: 'sq', setType: 'working' }],
      ['Push-up', '0 of 2 sets', { type: 'enter', templateExerciseId: 'pu', setType: 'working' }],
      ['Back', null, { type: 'back' }],
    ]);
  });

  test('a working set by default, a warmup one tap away', () => {
    const { prompt, dock } = add('sq', 'working');
    expect(prompt).toBe('Set 2. What did you do?');
    expect(formOf(dock)).toMatchObject({ setId: null, type: 'working', loadKg: 80, reps: 9 });
    expect(dock.tiles.map((tile) => tile.answer)).toEqual([{ type: 'enter', templateExerciseId: 'sq', setType: 'warmup' }, { type: 'back' }]);
    expect(formOf(add('sq', 'warmup').dock)).toMatchObject({ title: 'Back Squat · Warmup 1', type: 'warmup' });
  });

  test('a bodyweight exercise takes reps only', () => {
    expect(formOf(add('pu', 'working').dock)).toMatchObject({ bodyweight: true, loadKg: null, reps: 8 });
  });

  test('a failed one keeps its values and is settled before anything else (DATA-2)', () => {
    const pending: PendingSet = { templateExerciseId: 'pu', setType: 'working', loadKg: null, reps: 11, status: 'failed' };
    const failed = chat(squats([80, 9]), { pending }, { ended: true });
    expect(tilesOf(failed.dock).primary).toMatchObject({ label: 'Try again', detail: '11 reps' });
    expect(exercise(failed, 'Push-up').lines.at(-1)).toMatchObject({ text: '11 reps', saved: false });
    const change = add('pu', 'working', { pending });
    expect(formOf(change.dock)).toMatchObject({ reps: 11 });
    expect(change.dock.tiles.map((tile) => tile.answer)).toEqual([{ type: 'back' }]);
  });
});

test('the tone is plain: no prompt or tile exclaims', () => {
  const views = [chat(), chat(squats([80, 10])), chat(squats([80, 5])), chat(threeSquats), chat(threeSquats, { skippedIds: ['pu'] }), chat([], {}, { first: true })];
  expect(JSON.stringify(views)).not.toContain('!');
});
