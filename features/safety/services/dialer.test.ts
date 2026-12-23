import { Linking } from 'react-native';
import { dial } from './dialer';

const mockRegion: { emergencyRegion: { emergency: { number: string } | null; crisis: { number: string } | null } | null } = { emergencyRegion: null };
jest.mock('../safety.region', () => ({ get emergencyRegion() { return mockRegion.emergencyRegion; } }));
let open: jest.SpyInstance;
beforeEach(() => {
  mockRegion.emergencyRegion = { emergency: { number: '555' }, crisis: { number: '+1 (777) 0-1' } };
  open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  // The preset already mocks openURL, so earlier calls survive restoreAllMocks.
  open.mockClear();
});
afterEach(() => jest.restoreAllMocks());

test('each target opens its own tel: URL with digits only', async () => {
  await dial('emergency');
  await dial('crisis');
  expect(open.mock.calls).toEqual([['tel:555'], ['tel:+177701']]);
});

test('a missing number never opens a call, and a failed prompt is a typed error', async () => {
  mockRegion.emergencyRegion = { emergency: { number: '555' }, crisis: null };
  await expect(dial('crisis')).rejects.toMatchObject({ code: 'regionNotSet' });
  mockRegion.emergencyRegion = null;
  await expect(dial('emergency')).rejects.toMatchObject({ code: 'regionNotSet' });
  expect(open).not.toHaveBeenCalled();
  mockRegion.emergencyRegion = { emergency: { number: '555' }, crisis: null };
  open.mockRejectedValue(new Error('no phone'));
  await expect(dial('emergency')).rejects.toMatchObject({ code: 'dialFailed' });
});
