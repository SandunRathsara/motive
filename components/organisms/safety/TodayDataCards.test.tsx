import { AccessibilityInfo } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { DataCardsViewModel } from '@/features/safety';
import { TodayDataCards } from './TodayDataCards';

const card = (sign: 'suddenWeightChange' | 'sustainedUnderFloor', text: string) => ({ sign, tier: 'clinician' as const, text, actions: [{ id: 'dismiss' as const, label: 'Dismiss' }] });
const model = (extra: Partial<DataCardsViewModel> = {}): DataCardsViewModel => ({ cards: [], busy: false, errorText: null, dismiss: jest.fn(), ...extra });

test('no open episode renders nothing', async () => {
  await render(<TodayDataCards model={model()} />);
  expect(screen.toJSON()).toBeNull();
});

test('cards keep their order and Dismiss names its own episode', async () => {
  const value = model({ cards: [{ episodeId: 'a', card: card('suddenWeightChange', 'Weight card') }, { episodeId: 'b', card: card('sustainedUnderFloor', 'Floor card') }] });
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  announce.mockClear();
  await render(<TodayDataCards model={value} />);
  expect(announce.mock.calls).toEqual([['Weight card Floor card']]);
  expect(screen.getAllByRole('alert').map((node) => node.props.children)).toEqual(['Weight card', 'Floor card']);
  await fireEvent.press(screen.getAllByRole('button', { name: 'Dismiss' })[1]);
  expect(jest.mocked(value.dismiss).mock.calls).toEqual([['b']]);
});

test('a read or dismissal failure is said, never hidden', async () => {
  await render(<TodayDataCards model={model({ errorText: "Couldn't dismiss this card. Try again." })} />);
  expect(screen.getByText("Couldn't dismiss this card. Try again.")).toBeOnTheScreen();
});
