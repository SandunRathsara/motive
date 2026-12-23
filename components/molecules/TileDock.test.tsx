import { fireEvent, render, screen } from '@testing-library/react-native';
import { TileDock } from './TileDock';

const tile = (key: string, detail: string | null = null) => ({ key, label: `Label ${key}`, detail, accessibilityLabel: `Spoken ${key}` });

test('each tile is a labelled button that answers with itself; its reason is the hint', async () => {
  const onPress = jest.fn();
  await render(<TileDock primary={tile('main', 'Recommended')} tiles={[tile('a', '+1 rep'), tile('b')]} onPress={onPress} />);
  expect(screen.getByRole('button', { name: 'Spoken main' })).toHaveProp('accessibilityHint', 'Recommended');
  expect(screen.getByText('+1 rep')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('primary-tile'));
  await fireEvent.press(screen.getByRole('button', { name: 'Spoken b' }));
  expect(onPress.mock.calls.map(([pressed]) => pressed.key)).toEqual(['main', 'b']);
});

test('the primary tile comes last, nearest the thumb', async () => {
  await render(<TileDock primary={tile('main')} tiles={[tile('a'), tile('b')]} onPress={jest.fn()} />);
  expect(screen.getAllByRole('button').map((button) => button.props.accessibilityLabel)).toEqual(['Spoken a', 'Spoken b', 'Spoken main']);
});

test('while disabled nothing answers; without a primary only the choices show', async () => {
  const onPress = jest.fn();
  await render(<TileDock primary={tile('main')} tiles={[tile('a')]} disabled onPress={onPress} />);
  for (const button of screen.getAllByRole('button')) {
    expect(button).toBeDisabled();
    await fireEvent.press(button);
  }
  expect(onPress).not.toHaveBeenCalled();
  await screen.rerender(<TileDock primary={null} tiles={[tile('a')]} onPress={onPress} />);
  expect(screen.queryByTestId('primary-tile')).toBeNull();
});
