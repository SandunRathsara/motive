import { AccessibilityInfo, ScrollView, type ScrollViewInstance } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ThreadItem } from '@/features/workouts';
import { SessionThread } from './SessionThread';
import { exerciseItem } from './__fixtures__/session';

const now: ThreadItem = { kind: 'prompt', key: 'now', text: 'Got it. Set 2, go for 9?' };
const setup = (overrides: Partial<Parameters<typeof SessionThread>[0]> = {}) => {
  const props = {
    title: 'Full Body', items: [exerciseItem(), now], prompt: 'Got it. Set 2, go for 9?', active: true, now: () => 0,
    onAnswer: jest.fn(), onAddThirty: jest.fn(), onSkipRest: jest.fn(), onOpenHistory: jest.fn(), onDeleteSession: jest.fn(), ...overrides,
  };
  return { props, element: <SessionThread {...props} /> };
};

let announce: jest.SpyInstance;
beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
  announce.mockClear();
});
afterEach(() => { jest.restoreAllMocks(); });

test('reads as a conversation: each question, its answer, then the current question', async () => {
  await render(setup().element);
  expect(screen.getByRole('header', { name: 'Back Squat · 3 × 6–10' })).toBeOnTheScreen();
  expect(screen.getByText('Set 1. Go for 9?')).toBeOnTheScreen();
  expect(screen.getByText('Set 1 · ✓ Saved')).toBeOnTheScreen();
  expect(screen.getByTestId('current-prompt')).toHaveTextContent('Got it. Set 2, go for 9?');
});

test('tapping an answer edits that set; history and delete stay reachable', async () => {
  const { element, props } = setup();
  await render(element);
  await fireEvent.press(screen.getByRole('button', { name: 'Set 1, 80 kilograms for 9 reps, saved' }));
  expect(props.onAnswer).toHaveBeenCalledWith({ type: 'edit', setId: 'set-1' });
  await fireEvent.press(screen.getByRole('button', { name: 'Back Squat history' }));
  expect(props.onOpenHistory).toHaveBeenCalledWith('back-squat');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete session' }));
  expect(props.onDeleteSession).toHaveBeenCalledTimes(1);
});

test('a set that failed to save says so in words, never as saved', async () => {
  const failed = exerciseItem({ lines: [{
    kind: 'answer', key: 'failed', label: 'Set 1', text: '80 kg × 9', saved: false, accessibilityLabel: 'Set 1, 80 kilograms for 9 reps, not saved',
    answer: { type: 'enter', templateExerciseId: 'squat', setType: 'working' },
  }] });
  await render(setup({ items: [failed, now] }).element);
  expect(screen.getByText('Set 1 · Not saved')).toBeOnTheScreen();
  expect(screen.queryByText(/✓ Saved/)).toBeNull();
});

test('a finished exercise folds to one line and opens again', async () => {
  await render(setup({ items: [exerciseItem({ collapsedText: 'Done: 80 × 9', startsCollapsed: true }), now] }).element);
  const section = () => screen.getByRole('button', { name: 'Back Squat, Done: 80 × 9' });
  expect(section()).toHaveProp('accessibilityState', { expanded: false });
  expect(screen.queryByText('Set 1. Go for 9?')).toBeNull();
  await fireEvent.press(section());
  expect(screen.getByText('Set 1. Go for 9?')).toBeOnTheScreen();
  await fireEvent.press(section());
  expect(screen.queryByText('Set 1. Go for 9?')).toBeNull();
});

test('a new question is announced politely; the first one is left to the screen itself', async () => {
  const view = await render(setup().element);
  expect(announce).not.toHaveBeenCalled();
  await view.rerender(setup({ prompt: 'Got it. Last set, go for 8?' }).element);
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith('Got it. Last set, go for 8?', { queue: true });
});

describe('following the newest item', () => {
  const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
  const scroll = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });
  // The React Native jest mock shares one jest.fn across ScrollView instances.
  const scrollToEnd = () => jest.mocked((ScrollView as unknown as { prototype: ScrollViewInstance }).prototype.scrollToEnd);
  const thread = () => screen.getByTestId('session-thread');
  const open = async () => {
    await render(setup({ items: [exerciseItem({ collapsedText: 'Done: 80 × 9' }), now] }).element);
    await fireEvent(thread(), 'layout', layout(300));
    await fireEvent(thread(), 'contentSizeChange', 390, 1_000);
    scrollToEnd().mockClear();
  };

  test('at the bottom, a new item or a taller dock keeps it in view, without animation', async () => {
    await open();
    await fireEvent(thread(), 'contentSizeChange', 390, 1_120);
    await fireEvent(thread(), 'layout', layout(220));
    expect(scrollToEnd()).toHaveBeenCalledTimes(2);
    expect(scrollToEnd()).toHaveBeenLastCalledWith({ animated: false });
    expect(screen.queryByRole('button', { name: 'Jump to current set' })).toBeNull();
  });

  test('scrolled up, nothing moves and the pill leads back', async () => {
    await open();
    await fireEvent.scroll(thread(), scroll(100));
    await fireEvent(thread(), 'contentSizeChange', 390, 1_120);
    expect(scrollToEnd()).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Jump to current set' }));
    expect(scrollToEnd()).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Jump to current set' })).toBeNull();
  });

  test('opening an earlier exercise does not throw the reader back to the end', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Back Squat, Done: 80 × 9' }));
    await fireEvent(thread(), 'contentSizeChange', 390, 1_400);
    expect(scrollToEnd()).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Jump to current set' })).toBeOnTheScreen();
  });
});
