import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ConsentViewModel } from '@/features/consent';
import { ConsentSettings } from './ConsentSettings';
import { ConsentSheet } from './ConsentSheet';

const terms = { provider: 'Anthropic', termsVersion: '1', dataSent: 'Data sent copy', retention: 'Retention copy', withoutIt: 'Without copy' };
const model = (changes: Partial<ConsentViewModel> = {}): ConsentViewModel => ({
  kind: 'aiCoach', status: 'notAsked', terms, busy: false, errorText: null, grant: jest.fn(async () => true), revoke: jest.fn(async () => true), ...changes,
});

test('asking names the provider, data, retention and what works without it, then grants', async () => {
  const off = model();
  await render(<ConsentSettings model={off} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI Coach' }));
  for (const text of ['Anthropic', 'Data sent copy', 'Retention copy', 'Without copy']) expect(screen.getByText(text)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Agree and turn on' }));
  expect(off.grant).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByTestId('consent-sheet')).toBeNull());
});

test('turning off confirms with the retention copy, and Keep on changes nothing', async () => {
  const on = model({ status: 'granted' });
  await render(<ConsentSettings model={on} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI Coach' }));
  expect(screen.getByText('Retention copy')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Keep on' }));
  expect(on.revoke).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'AI Coach' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Turn off' }));
  expect(on.revoke).toHaveBeenCalledTimes(1);
});

test('a choice that was not saved keeps the sheet open with its reason', async () => {
  const onClose = jest.fn();
  const failed = model({ grant: jest.fn(async () => false), errorText: 'Your choice wasn’t saved. Try again.' });
  await render(<ConsentSheet model={failed} mode="ask" onClose={onClose} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Agree and turn on' }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByText('Your choice wasn’t saved. Try again.')).toBeOnTheScreen();
});

test('the food AI label opens what is sent, with nothing to agree to or turn off (COACH-4)', async () => {
  const onClose = jest.fn();
  await render(<ConsentSheet model={model({ kind: 'foodRecognition', status: 'granted' })} mode="about" onClose={onClose} />);
  expect(screen.getByRole('header', { name: 'Food recognition uses your data' })).toBeOnTheScreen();
  for (const text of ['Anthropic', 'Data sent copy', 'Retention copy']) expect(screen.getByText(text)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /turn o/i })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('without a provider nothing can be agreed to, and changed terms are explained', async () => {
  await render(<ConsentSheet model={model({ status: 'termsChanged', terms: { ...terms, provider: null } })} mode="ask" onClose={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Agree and turn on' })).toBeDisabled();
  expect(screen.getByText(/The terms changed since you agreed/)).toBeOnTheScreen();
});
