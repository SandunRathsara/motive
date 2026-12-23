import { act, renderHook } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { emergencyRegion } from '../safety.region';
import { useEscalationCall } from './useEscalationCall';

let openURL: jest.SpiedFunction<typeof Linking.openURL>;
beforeEach(() => { openURL = jest.spyOn(Linking, 'openURL').mockReset().mockResolvedValue(undefined); });
afterEach(() => { jest.restoreAllMocks(); });

test.each([['emergency', '1990'], ['crisis', '1333']] as const)('the %s button opens the call prompt for %s, and says nothing when it opens (SAFE-7)', async (target, number) => {
  const { result } = await renderHook(() => useEscalationCall());
  await act(() => result.current.call(target));
  expect(openURL.mock.calls).toEqual([[`tel:${number}`]]);
  expect(result.current.errorText).toBeNull();
});

test('a call that can’t start leaves the right number to dial by hand, until a later call works', async () => {
  openURL.mockRejectedValue(new Error('no phone'));
  const { result } = await renderHook(() => useEscalationCall());
  await act(() => result.current.call('crisis'));
  expect(result.current.errorText).toBe("Couldn't start the call. Dial 1333 in the Phone app.");
  await act(() => result.current.call('emergency'));
  expect(result.current.errorText).toBe("Couldn't start the call. Dial 1990 in the Phone app.");
  openURL.mockResolvedValue(undefined);
  await act(() => result.current.call('emergency'));
  expect(result.current.errorText).toBeNull();
});

test('an unset number never dials anything and still says what to do', async () => {
  jest.replaceProperty(emergencyRegion!, 'crisis', null);
  const { result } = await renderHook(() => useEscalationCall());
  await act(() => result.current.call('crisis'));
  expect(openURL).not.toHaveBeenCalled();
  expect(result.current.errorText).toBe("Couldn't start the call. Dial the number in the Phone app.");
});
