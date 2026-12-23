import { fireEvent, render, screen } from '@testing-library/react-native';
import type { SafetyFixtureReport } from '@/features/safety';
import { SafetyFixturesTemplate } from './SafetyFixturesTemplate';
import { SafetyGalleryTemplate } from './SafetyGalleryTemplate';
import { SettingsTemplate } from './SettingsTemplate';

const report: SafetyFixtureReport = { passed: true, fixtureSummary: '10 of 10 fixtures passed (set 1)', failures: [], regionProblems: [], regionSummary: 'Testland · 555' };

test('the runner says whether everything passed, and lists each failure and region problem', async () => {
  await render(<SafetyFixturesTemplate report={report} />);
  expect(screen.getByRole('header', { name: 'All checks passed' })).toBeOnTheScreen();
  expect(screen.getByText('10 of 10 fixtures passed (set 1)')).toBeOnTheScreen();
  await screen.rerender(<SafetyFixturesTemplate report={{ ...report, passed: false, regionSummary: null, regionProblems: ['Region not set'], failures: [{ text: 'Chest day', expected: 'no match', actual: 'chestPain' }] }} />);
  expect(screen.getByRole('header', { name: 'Some checks failed' })).toBeOnTheScreen();
  for (const text of ['Region not set', 'Chest day', 'Expected: no match', 'Got: chestPain']) expect(screen.getByText(text)).toBeOnTheScreen();
});

test('the gallery forwards card actions and shows a call failure', async () => {
  const onAction = jest.fn();
  await render(<SafetyGalleryTemplate errorText="Couldn't start the call." onAction={onAction}
    items={[{ key: 'a', title: 'chestPain · chat', card: { sign: 'chestPain', tier: 'urgent', text: 'Card', actions: [{ id: 'callEmergency', label: 'Call 555' }] } }]} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Call 555' }));
  expect(onAction).toHaveBeenCalledWith('callEmergency');
  expect(screen.getByText("Couldn't start the call.")).toBeOnTheScreen();
});

test('Settings shows the safety tools only when the build supplies them', async () => {
  const seed = { busy: false, statusText: null, errorText: null, seed: jest.fn(), clear: jest.fn() };
  const onOpenFixtures = jest.fn(), onOpenGallery = jest.fn();
  await render(<SettingsTemplate />);
  expect(screen.queryByText('Safety fixtures')).toBeNull();
  await screen.rerender(<SettingsTemplate safetyVerification={{ seed, onOpenFixtures, onOpenGallery }} />);
  for (const name of ['Safety fixtures', 'Escalation Card gallery', 'Seed a 4% weight change', 'Clear seeded weigh-ins']) await fireEvent.press(screen.getByRole('button', { name }));
  for (const handler of [onOpenFixtures, onOpenGallery, seed.seed, seed.clear]) expect(handler).toHaveBeenCalledTimes(1);
});
