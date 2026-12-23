import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ExpenditureDetailViewModel } from '@/features/nutrition';
import { ExpenditureTemplate } from './ExpenditureTemplate';

type Content = NonNullable<ExpenditureDetailViewModel['content']>;
const content: Content = {
  estimate: { known: true, valueText: '2,300 kcal per day' }, windowText: '1 November – 21 November', excluded: ['2 days with nothing logged'],
  figures: [{ label: 'Logged Days', value: '19 of 21' }], usedText: 'The latest review settled on 2,466 kcal per day.', targetText: '2,250 kcal · −0.5% per week',
  nextReviewText: 'Next review: from 29 November', underFloorText: null, skippedText: null,
  reviews: [{ id: '2026-11-22', dateText: '22 November', headline: 'No change', details: ['Change under 100 kcal.'], estimateText: null, underFloorText: null }],
};
const ready = (overrides: Partial<Content> = {}): ExpenditureDetailViewModel => ({ status: 'ready', content: { ...content, ...overrides }, retry: jest.fn() });

test('a known estimate shows its figures, what was left out and each review’s reason', async () => {
  const onEditKcal = jest.fn();
  await render(<ExpenditureTemplate model={ready()} onEditKcal={onEditKcal} />);
  expect(screen.getByText('2,300 kcal per day')).toBeOnTheScreen();
  expect(screen.getByLabelText('Logged Days: 19 of 21')).toBeOnTheScreen();
  expect(screen.getByText('2 days with nothing logged')).toBeOnTheScreen();
  expect(screen.getByText('Change under 100 kcal.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit kcal target' }));
  expect(onEditKcal).toHaveBeenCalledTimes(1);
});

test('an insufficient estimate shows the shortfall and no number in its place', async () => {
  await render(<ExpenditureTemplate model={ready({ estimate: { known: false, shortfallText: '11 of 14 Logged Days, 5 of 8 weigh-ins' }, figures: [], reviews: [] })} onEditKcal={jest.fn()} />);
  expect(screen.getByText('Insufficient')).toBeOnTheScreen();
  expect(screen.getByText('11 of 14 Logged Days, 5 of 8 weigh-ins')).toBeOnTheScreen();
  expect(screen.queryByText('2,300 kcal per day')).toBeNull();
  expect(screen.getByText('No reviews yet.')).toBeOnTheScreen();
});

test('loading and failure never show figures', async () => {
  const retry = jest.fn();
  const view = await render(<ExpenditureTemplate model={{ status: 'loading', content: null, retry }} onEditKcal={jest.fn()} />);
  expect(screen.getByText('Loading your Expenditure Estimate…')).toBeOnTheScreen();
  await view.rerender(<ExpenditureTemplate model={{ status: 'error', content: null, retry }} onEditKcal={jest.fn()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/kcal per day/)).toBeNull();
});
