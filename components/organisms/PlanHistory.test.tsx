import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PlanVersionRowViewModel } from '@/features/plan';
import { PlanHistory } from './PlanHistory';

const row = (number: number, extra: Partial<PlanVersionRowViewModel> = {}): PlanVersionRowViewModel => ({
  number, label: `Plan v${number}`, dateText: '9 Nov 2026', sourceText: 'Your edit', diffLines: ['Protein floor (g) 144 → 150'], changeNumber: null, revertNumber: null, ...extra,
});

test('Revert and Why? appear only on the rows that have them', async () => {
  const onRevert = jest.fn();
  const onOpenChange = jest.fn();
  await render(<PlanHistory busy={false} failure={{ number: 2, text: 'Not saved.' }} notApplied={[]} onRevert={onRevert} onOpenChange={onOpenChange} versions={[
    row(4, { sourceText: 'Plan Change #2', diffLines: ['Weekly sessions 4 → 3'], changeNumber: 2, revertNumber: 2 }),
    row(3, { sourceText: 'Plan Change #1', changeNumber: 1 }), row(2), row(1, { sourceText: 'Starting plan' }),
  ]} />);
  expect(screen.getByLabelText('Weekly sessions 4 to 3')).toHaveTextContent('Weekly sessions 4 → 3');
  expect(screen.getAllByRole('button').map((button) => button.props.accessibilityLabel)).toEqual(['Why Plan Change #2?', 'Revert Plan Change #2', 'Why Plan Change #1?']);
  expect(screen.getAllByRole('alert')).toHaveLength(1); // Only beside the change whose Revert failed.
  await fireEvent.press(screen.getByRole('button', { name: 'Revert Plan Change #2' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Why Plan Change #1?' }));
  expect([onRevert.mock.calls, onOpenChange.mock.calls]).toEqual([[[2]], [[1]]]);
});

test('proposals that never took effect stay collapsed until asked for, and open their explanation', async () => {
  const onOpenChange = jest.fn();
  await render(<PlanHistory busy={false} failure={null} versions={[row(1)]} onRevert={jest.fn()} onOpenChange={onOpenChange}
    notApplied={[{ number: 5, title: 'Weekly target 4 → 3 sessions', stateText: 'Not now on 9 Nov 2026' }]} />);
  expect(screen.queryByText('Weekly target 4 → 3 sessions')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Not applied (1)' }));
  expect(screen.getByText('Not now on 9 Nov 2026')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Weekly target 4 → 3 sessions' }));
  expect(onOpenChange).toHaveBeenCalledWith(5);
});
