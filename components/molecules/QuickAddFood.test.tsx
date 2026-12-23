import { fireEvent, render, screen } from '@testing-library/react-native';
import { QuickAddFood } from './QuickAddFood';

test('opens the add-food sheet, and its pinned text is capped with the Large Content Viewer behind it', async () => {
  const onPress = jest.fn();
  await render(<QuickAddFood onPress={onPress} />);
  const button = screen.getByRole('button', { name: 'Add food' });
  expect(button).toHaveProp('accessibilityShowsLargeContentViewer', true);
  expect(button).toHaveProp('accessibilityLargeContentTitle', 'Add food');
  expect(screen.getByText('Food')).toHaveProp('maxFontSizeMultiplier', 1.5);
  await fireEvent.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});
