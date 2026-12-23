import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ProxyEnrollmentViewModel } from '@/features/ai-proxy';
import { AiProxyTemplate } from './AiProxyTemplate';

const model = (changes: Partial<ProxyEnrollmentViewModel> = {}): ProxyEnrollmentViewModel => ({
  key: { state: 'ready', fingerprint: 'abcd 1234', software: false }, connection: { state: 'idle' }, shareErrorText: null,
  retryKey: jest.fn(), share: jest.fn(async () => {}), check: jest.fn(), ...changes,
});

test('a ready key shows its fingerprint and both actions', async () => {
  const props = model();
  await render(<AiProxyTemplate model={props} />);
  expect(screen.getByText('abcd 1234')).toBeOnTheScreen();
  expect(screen.queryByText(/Software key/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Share public key' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Check connection' }));
  expect(props.share).toHaveBeenCalledTimes(1);
  expect(props.check).toHaveBeenCalledTimes(1);
});

test('the result is text, and a running check cannot be repeated', async () => {
  await render(<AiProxyTemplate model={model({ connection: { state: 'done', status: 'notEnrolled', label: 'Not enrolled', detail: 'Share it.' } })} />);
  expect(screen.getByText('Not enrolled')).toBeOnTheScreen();
  await screen.rerender(<AiProxyTemplate model={model({ connection: { state: 'checking' } })} />);
  expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
});

test('without a key there is a reason and a retry, nothing to share and no check', async () => {
  const props = model({ key: { state: 'failed', text: 'No Secure Enclave.' } });
  await render(<AiProxyTemplate model={props} />);
  expect(screen.getByText('No Secure Enclave.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Share public key' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Check connection' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(props.retryKey).toHaveBeenCalledTimes(1);
});
