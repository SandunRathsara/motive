import type { ActiveSessionActions, ActiveSessionViewModel, ChatTile, ChatViewModel, DockPrompt, SetEntryForm, ThreadItem } from '@/features/workouts';

/** Test builders for the session chat. Values mirror what the workouts hook produces. */

export function tile(overrides: Partial<ChatTile> = {}): ChatTile {
  return {
    key: 'suggested', label: '80 kg × 9', detail: 'Recommended', accessibilityLabel: 'Log 80 kilograms for 9 reps',
    answer: { type: 'log', templateExerciseId: 'squat', setType: 'working', loadKg: 80, reps: 9 },
    ...overrides,
  };
}
export const somethingElse = tile({
  key: 'enter-working', label: 'Something else', detail: null, accessibilityLabel: 'Something else',
  answer: { type: 'enter', templateExerciseId: 'squat', setType: 'working' },
});
export const back = tile({ key: 'back', label: 'Back', detail: null, accessibilityLabel: 'Back', answer: { type: 'back' } });

export function form(overrides: Partial<SetEntryForm> = {}): SetEntryForm {
  return { title: 'Back Squat · Set 2', templateExerciseId: 'squat', setId: null, type: 'working', loadKg: 80, reps: 9, bodyweight: false, incrementKg: 2.5, ...overrides };
}
export const tilesDock: DockPrompt = { kind: 'tiles', primary: tile(), tiles: [somethingElse] };
/** What a finished session being corrected offers (G9). */
export const finishedDock: DockPrompt = {
  kind: 'tiles', primary: tile({ key: 'done', label: 'Done', detail: null, accessibilityLabel: 'Done', answer: { type: 'done' } }),
  tiles: [tile({ key: 'add-set', label: 'Add a set', detail: null, accessibilityLabel: 'Add a set', answer: { type: 'browse' } })],
};
export const entryDock = (overrides: Partial<SetEntryForm> = {}): DockPrompt => ({ kind: 'entry', key: 'enter', form: form(overrides), tiles: [back] });

export function exerciseItem(overrides: Partial<Extract<ThreadItem, { kind: 'exercise' }>> = {}): ThreadItem {
  return {
    kind: 'exercise', key: 'squat', exerciseId: 'back-squat', name: 'Back Squat', prescriptionText: '3 × 6–10', collapsedText: null, startsCollapsed: false,
    lines: [
      { kind: 'prompt', key: 'set-1:question', text: 'Set 1. Go for 9?' },
      {
        kind: 'answer', key: 'set-1', label: 'Set 1', text: '80 kg × 9', saved: true, accessibilityLabel: 'Set 1, 80 kilograms for 9 reps, saved',
        answer: { type: 'edit', setId: 'set-1' },
      },
    ],
    ...overrides,
  };
}

const question = 'Got it. Set 2, go for 9?';
export function chat(overrides: Partial<ChatViewModel> = {}): ChatViewModel {
  return {
    current: { name: 'Back Squat', setText: 'Set 2 of 3' }, prompt: question, dock: tilesDock, busy: false,
    thread: [exerciseItem(), { kind: 'prompt', key: 'now', text: question }],
    ...overrides,
  };
}

type ReadySession = Extract<ActiveSessionViewModel, { status: 'ready' }>;
export function readySession(overrides: Partial<ReadySession> = {}): ReadySession {
  return {
    status: 'ready', templateName: 'Full Body', startedAt: 1_000_000, active: true, deload: false, exercises: [],
    loggedWorkingSets: 1, prescribedWorkingSets: 6, progressText: '1 of 6 sets', rest: null, chat: chat(),
    ...overrides,
  };
}

export const sessionActions = (): jest.Mocked<Pick<ActiveSessionActions, 'touch' | 'addThirtySeconds' | 'skipRest'>> =>
  ({ touch: jest.fn(), addThirtySeconds: jest.fn(), skipRest: jest.fn() });
