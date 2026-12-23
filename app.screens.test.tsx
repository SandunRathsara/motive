// Keep Router integration tests outside app/ so they cannot become filesystem routes.
// The whole real app over a real migrated record: only native modules, the network and the build are faked.
import './lib/utils/testing/late-date-now';
import { act, cleanup, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import { AccessibilityInfo, AppState, Linking } from 'react-native';
import type { CoachingRequest, CoachingResponse } from './lib/contracts/ai-proxy';
import type { SqlExecutor } from './lib/persistence';
import { openRecord } from './lib/persistence';
import { memoryAdapters } from './lib/persistence/testing/memory-adapters';
import { nodeExecutor } from './lib/persistence/testing/node-executor';
import { queryClient } from './lib/query/client';
import { consentService } from './features/consent/services/consent-service';
import { completeOnboarding } from './features/onboarding/services/complete-onboarding';
import { loadVerificationScenario } from './features/verification/services/verification-loader';
import { healthEraseParticipant } from './features/health/services/erase-participant';
import { FakeHealthKitAdapter } from './features/health/services/fake-healthkit';

let mockAdapters: ReturnType<typeof memoryAdapters>;
let mockHealthKit: FakeHealthKitAdapter;
let mockVerification = false;
const mockAsk = jest.fn<Promise<CoachingResponse>, [CoachingRequest]>();
const mockRecognize = jest.fn();
const mockNetwork = {
  online: true, listeners: new Set<(state: object) => void>(),
  set(online: boolean) { this.online = online; for (const listener of this.listeners) listener({ isConnected: online, isInternetReachable: online }); },
};
jest.mock('./global.css', () => ({}));
// Jest can't follow the dynamic import of the device adapters, so the same opener gets the test's adapters here.
jest.mock('./lib/persistence', () => {
  const actual = jest.requireActual<typeof import('./lib/persistence')>('./lib/persistence');
  const sentinel = () => actual.createLaunchSentinel(mockAdapters.storage);
  return {
    ...actual, openRecord: () => actual.openRecord(mockAdapters), recordStorage: () => actual.recordStorage(mockAdapters),
    launchSentinel: { read: () => sentinel().read(), write: (build: string) => sentinel().write(build), clear: () => sentinel().clear() },
  };
});
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(async () => true), hideAsync: jest.fn(async () => {}) }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({ isConnected: mockNetwork.online, isInternetReachable: mockNetwork.online }),
  addNetworkStateListener: (listener: (state: object) => void) => {
    mockNetwork.listeners.add(listener);
    return { remove: () => mockNetwork.listeners.delete(listener) };
  },
}));
jest.mock('./lib/build', () => ({ ...jest.requireActual('./lib/build'), workerUrl: 'https://worker.example' }));
jest.mock('./features/health/services/healthkit-native', () => ({ createNativeHealthKitAdapter: () => mockHealthKit }));
jest.mock('./features/coach/services/coaching', () => ({ coachingService: { ask: (body: string) => mockAsk(JSON.parse(body)) } }));
jest.mock('./features/food/services/recognition', () => ({ recognition: { recognize: (...args: unknown[]) => mockRecognize(...args) } }));
jest.mock('./features/safety/services/load-verification-tools', () => ({
  get verificationTools() { return mockVerification ? jest.requireActual('./features/safety/services/verification-tools') : null; },
}));

const now = new Date(2026, 10, 11, 13, 0).getTime(); // A Wednesday, just after lunch.
let db: SqlExecutor;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  jest.spyOn(console, 'info').mockImplementation(() => {});
  // React Native's Jest stand-in is a function; the app opens in the foreground.
  Object.assign(AppState, { currentState: 'active' });
  db = nodeExecutor();
  mockAdapters = memoryAdapters(db);
  mockHealthKit = new FakeHealthKitAdapter();
  mockVerification = false;
  mockAsk.mockReset();
  mockRecognize.mockReset();
  queryClient.setDefaultOptions({ queries: { networkMode: 'always', retry: false, gcTime: Infinity }, mutations: { networkMode: 'always', retry: false, gcTime: Infinity } });
  await openRecord();
  await completeOnboarding({
    sex: 'male', age: 30, heightCm: 180, weightKg: 80, activityLevel: 1.5, weightOrigin: { kind: 'typed' }, goal: 'fatLoss', ratePreset: -0.5, weeklySessionTarget: 3,
  }, { now: () => now - 20 * 86_400_000 });
});
afterEach(async () => {
  await cleanup();
  await healthEraseParticipant.quiesce();
  await healthEraseParticipant.reset!();
  queryClient.clear();
  await act(async () => { mockNetwork.set(true); });
  await db.close();
  jest.restoreAllMocks();
});


const day = 86_400_000;
const open = async (path = '/', scenario?: string) => {
  if (scenario) await loadVerificationScenario(scenario, now);
  await renderRouter('./app', { initialUrl: path });
};
/** The newest match: a screen underneath stays mounted in the stack. */
const button = (name: string | RegExp) => screen.getAllByRole('button', { name }).at(-1)!;
const press = async (name: string | RegExp) => {
  await waitFor(() => expect(button(name)).toBeEnabled());
  await fireEvent.press(button(name));
};
const pressId = async (testID: string, index = 0) => {
  await waitFor(() => expect(screen.getAllByTestId(testID).at(index)).toBeEnabled());
  await fireEvent.press(screen.getAllByTestId(testID).at(index)!);
};
const see = (text: string | RegExp) => waitFor(() => expect(screen.getAllByText(text).at(-1)).toBeOnTheScreen());
const gone = (text: string | RegExp) => waitFor(() => expect(screen.queryByText(text)).toBeNull());
const at = (path: string) => waitFor(() => expect(screen).toHavePathnameWithParams(path));
/** A real SQLite refusal for every later write of this kind. */
const refuse = (write: string) => db.exec(`CREATE TRIGGER refuse BEFORE ${write} BEGIN SELECT RAISE(ABORT, 'refused'); END`);
const allow = () => db.exec('DROP TRIGGER refuse');
const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
const entryId = async () => (await db.getFirst<{ id: string }>('SELECT id FROM food_entry ORDER BY meal_time DESC'))!.id;
const draftId = async (text: string) => (await db.getFirst<{ id: string }>('SELECT id FROM food_draft WHERE text = ?', [text]))!.id;

describe('Today', () => {
  test('every number and link opens its own detail (TODAY-4), and Back returns to Today', async () => {
    await open('/', 'food-review-states');
    await see('4 meals to review');
    for (const [tap, path] of [
      [() => press('kcal target'), '/expenditure'], [() => pressId('intake-kcal'), '/expenditure'],
      [() => press('Protein floor'), '/settings/target?field=protein'], [() => press('Your plan'), '/plan'],
      [() => press('Settings'), '/settings'], [() => pressId('quick-add-food'), '/food/add'],
    ] as const) {
      await tap();
      await at(path);
      await testRouter.back('/');
    }
    await press('4 meals to review');
    await at('/fuel?date=today');
  });

  test('yesterday’s summary opens yesterday in Fuel, where food can still be added', async () => {
    await open('/', 'food-two-weeks');
    await pressId('today-yesterday');
    await at('/fuel?date=2026-11-10');
    await see('Yesterday');
    await pressId('fuel-add-food');
    await at('/food/add');
  });

  test('the trend line opens the signal it is about (SIG-10)', async () => {
    mockHealthKit.authorizationRequested = true;
    for (let ago = 0; ago < 35; ago++) {
      const time = now - ago * day - 3_600_000;
      mockHealthKit.addSample({
        uuid: `00000000-0000-4000-8000-0000000000${String(ago).padStart(2, '0')}`, type: 'restingHeartRate', value: ago < 7 ? 62 : 55, unit: 'bpm',
        startMs: time, endMs: time, source: { bundleId: 'watch', name: 'Watch' }, sourceRevision: {}, device: null, userEntered: false,
      });
    }
    await open();
    await pressId('today-trend-line');
    await at('/settings/signal/restingHeartRate');
    await see('Resting heart rate');
  });

  test('a refused Apply says so beside the card, and the message is gone after leaving Today', async () => {
    await open('/', 'frequency-down');
    await refuse('INSERT ON plan_version');
    await press(/^Apply /);
    await see('Not saved. Nothing was changed. Try again.');
    await press('Why?');
    await at('/plan/1');
    await testRouter.back('/');
    await gone('Not saved. Nothing was changed. Try again.');
    expect(button(/^Apply /)).toBeEnabled();
  });
});

describe('Fuel', () => {
  test.each(['garbage', '2026-02-31', '2027-01-01'])('a date it can’t show (%s) falls back to today', async (date) => {
    await open(`/fuel?date=${date}`);
    await see('Nothing logged yet today.');
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
  });

  test('steps between days, and opens the meal that was tapped', async () => {
    await open('/fuel', 'food-review-states');
    await press(/^Kola kanda, Milk/);
    await at(`/food/entry/${await entryId()}`);
    await see('Edit entry');
    await testRouter.back('/fuel');
    await press(/^rice, chicken curry and the usual/);
    await at(`/food/draft/${await draftId('rice, chicken curry and the usual')}`);
    await see('Review your meal');
    await testRouter.back('/fuel');
    await press('Previous day');
    await at('/fuel?date=2026-11-10');
    await press(/^Rice, Chicken curry|^Chicken curry, Rice/);
    await see('Edit entry');
    await testRouter.back('/fuel?date=2026-11-10');
    await press('Next day');
    await at('/fuel?date=today');
  });

  test('discarding a draft is one tap with an undo; a refused discard keeps the draft and says so', async () => {
    await open('/fuel', 'food-review-states');
    await see('something unreadable');
    await refuse('UPDATE ON food_draft');
    await pressId('food-draft-discard', 2);
    await see('Not saved. Nothing was changed. Try again.');
    expect(screen.getByText('something unreadable')).toBeOnTheScreen();
    await press('Previous day');
    await gone('Not saved. Nothing was changed. Try again.');
    await press('Next day');
    await see('something unreadable');
    await allow();
    await pressId('food-draft-discard', 2);
    await waitFor(() => expect(screen.queryByText('something unreadable')).toBeNull());
    await pressId('undo-button');
    await see('something unreadable');
  });

  test('Enable recognition asks for consent first, and the waiting draft is then sent', async () => {
    mockRecognize.mockReturnValue(new Promise(() => {}));
    await open('/fuel', 'food-review-states');
    await press('Enable recognition');
    await see('Turn on Food recognition?');
    expect(mockRecognize).not.toHaveBeenCalled();
    await press('Agree and turn on');
    await waitFor(() => expect(mockRecognize).toHaveBeenCalledWith(expect.objectContaining({ mode: 'sentence', text: 'rice and egg' }), expect.anything()));
    await gone('Turn on Food recognition?');
    await see('Recognizing your meal…');
  });

  test('a call that can’t start still tells the user to dial', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no phone'));
    await open('/fuel', 'food-review-states');
    await press('Call 1990');
    await see('Couldn’t start the call. Dial the number in the Phone app.');
  });

  test('an unreadable log is an error with a way back, never an empty day', async () => {
    await db.exec('ALTER TABLE food_entry RENAME TO hidden');
    await open('/fuel');
    await see('Couldn’t read your food. Your record hasn’t been changed.');
    await gone('Nothing logged yet today.');
    await db.exec('ALTER TABLE hidden RENAME TO food_entry');
    await press('Try again');
    await see('Nothing logged yet today.');
  });
});

describe('Food review', () => {
  test('Confirm saves, returns to Fuel and offers Undo, which brings the same draft back', async () => {
    await open('/fuel', 'food-review-states');
    const entries = await count('food_entry');
    await press(/^egg, Yesterday/);
    await pressId('food-confirm');
    await at('/fuel');
    expect(await count('food_entry')).toBe(entries + 1);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^egg, Yesterday/ })).toBeNull());
    await pressId('undo-button');
    await waitFor(() => expect(button(/^egg, Yesterday/)).toBeOnTheScreen());
    expect(await count('food_entry')).toBe(entries);
  });

  test('a refused delete stays on the meal and says so; the next one leaves', async () => {
    await open('/fuel', 'food-review-states');
    await press(/^Kola kanda, Milk/);
    await waitFor(() => expect(screen.getByTestId('food-delete')).toBeEnabled());
    await refuse('DELETE ON food_entry');
    await pressId('food-delete');
    await see('Not saved. Nothing was changed. Try again.');
    expect(screen.getByTestId('food-delete')).toBeEnabled();
    await allow();
    await pressId('food-delete');
    await at('/fuel');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Kola kanda, Milk/ })).toBeNull());
  });

  test('opened directly, Done has nothing to go back to and lands on Fuel', async () => {
    await loadVerificationScenario('food-review-states', now);
    await open(`/food/entry/${await entryId()}`);
    await pressId('food-done');
    await at('/fuel');
  });

  test('a first capture without consent opens the consent sheet once; Not now keeps the draft', async () => {
    await loadVerificationScenario('food-review-states', now);
    await open(`/food/draft/${await draftId('rice and egg')}?ask=1`);
    await see('Turn on Food recognition?');
    await press('Not now');
    await gone('Turn on Food recognition?');
    await see('Waiting for food recognition');
    expect(mockRecognize).not.toHaveBeenCalled();
  });

  test.each(['/food/draft/missing', '/food/entry/missing', '/food/nonsense/missing'])('%s says the meal is gone, and offers no Confirm and no retry', async (path) => {
    await open(path);
    await see(/^This meal is no longer there/);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByTestId('food-confirm')).toBeNull();
  });
});

describe('Plan', () => {
  test('Why? opens the explanation; Not now there is reflected on the Plan screen', async () => {
    await open('/plan', 'frequency-down');
    await press('Why?');
    await at('/plan/1');
    await see('How to reverse it');
    await pressId('plan-change-not-now', -1);
    await see(/^Not now on /);
    await testRouter.back('/plan');
    await waitFor(() => expect(screen.queryByText('Proposed')).toBeNull());
    await press('Not applied (1)');
    await press(/^Weekly .*3/);
    await at('/plan/1');
  });

  test('a failure on the Plan screen is not still shown once the change was applied from its explanation', async () => {
    await open('/plan', 'frequency-down');
    await refuse('INSERT ON plan_version');
    await press(/^Apply /);
    await see('Not saved. Nothing was changed. Try again.');
    await allow();
    await press('Why?');
    await at('/plan/1');
    await pressId('plan-change-apply', -1);
    await see(/^Applied on /);
    await testRouter.back('/plan');
    await see('Plan v2');
    await gone('Not saved. Nothing was changed. Try again.');
  });

  test('a refused Revert says so beside the change and leaves it applied', async () => {
    await open('/plan/1', 'apply-6');
    await waitFor(() => expect(screen.getByTestId('plan-change-revert')).toBeEnabled());
    await refuse('INSERT ON plan_version');
    await pressId('plan-change-revert');
    await see('Not saved. Nothing was changed. Try again.');
    await see(/^Applied on /);
    await allow();
    await pressId('plan-change-revert');
    await see(/^Reverted on /);
    await gone('Not saved. Nothing was changed. Try again.');
  });

  test.each(['0', 'abc', '1.5', '-1', '99', '99999999999999999999999'])('/plan/%s is a change that couldn’t be found, with nothing to press', async (number) => {
    await open(`/plan/${number}`, 'frequency-down');
    await see('This Plan Change couldn’t be found.');
    for (const id of ['plan-change-apply', 'ask-coach']) expect(screen.queryByTestId(id)).toBeNull();
  });

  test('an unreadable plan is an error, and Try again recovers', async () => {
    await loadVerificationScenario('frequency-down', now);
    await db.exec('ALTER TABLE plan_change RENAME TO hidden');
    await open('/plan');
    await see(/^Couldn’t read your plan\./);
    await db.exec('ALTER TABLE hidden RENAME TO plan_change');
    await press('Try again');
    await see('Proposed');
    await press('Expenditure and reviews');
    await at('/expenditure');
  });
});

describe('Coach', () => {
  const grant = async () => { await consentService.grant('aiCoach'); };
  const reply = (over: Partial<CoachingResponse> = {}) => mockAsk.mockImplementation(async ({ context }) => ({
    answer: 'Your plan is steady. Next step: keep logging. Want more detail?', evidenceRefs: [context.planChange?.ref ?? context.training.at(-1)?.ref ?? context.plan.ref],
    insufficientData: false, escalation: null, ...over,
  }));
  const ask = async (text: string) => {
    await waitFor(() => expect(screen.getAllByTestId('coach-composer').at(-1)).toBeOnTheScreen());
    await fireEvent.changeText(screen.getAllByTestId('coach-composer').at(-1)!, text);
    await pressId('coach-send', -1);
  };

  test('without consent nothing is sent: Send asks first and keeps the question', async () => {
    reply();
    await open('/coach', 'frequency-down');
    await see('Your Plan Changes, explained');
    await ask('How am I doing?');
    await see('Turn on AI Coach?');
    expect(mockAsk).not.toHaveBeenCalled();
    expect(screen.getByTestId('coach-composer')).toHaveDisplayValue('How am I doing?');
    await press('Agree and turn on');
    await waitFor(() => expect(screen.queryByText('Turn on AI Coach?')).toBeNull());
    await pressId('coach-send');
    await see(/^Your plan is steady/);
    expect(screen.getByTestId('coach-composer')).toHaveDisplayValue('');
  });

  test('a source chip opens the cited session, and the AI label what was sent', async () => {
    await grant();
    reply();
    await open('/coach', 'coach-recent-training');
    await ask('How was my last session?');
    await see(/^Your plan is steady/);
    await press(/^Source: /);
    await at('/session/coach-fixture-2/summary');
    await testRouter.back('/coach');
    await press('AI, uses your data');
    await at('/coach/context');
    await see('How was my last session?');
  });

  test('Ask the coach on a Plan Change asks about that change, and Back returns to it', async () => {
    await grant();
    reply();
    await open('/plan/1', 'frequency-down');
    await pressId('ask-coach');
    await at('/coach/thread?planChange=1');
    await see(/^Plan Change #1/);
    await ask('Why this?');
    await see(/^Your plan is steady/);
    expect(mockAsk.mock.calls[0][0].context.planChange).toMatchObject({ number: 1 });
    await press(/^Source: /);
    await at('/coach/source?kind=planChange&id=1');
    await testRouter.back('/coach/thread?planChange=1');
    await testRouter.back('/plan/1');
  });

  test('Ask the coach asks for consent on the explanation itself, then opens the thread', async () => {
    await open('/plan/1', 'frequency-down');
    await pressId('ask-coach');
    await see('Turn on AI Coach?');
    await at('/plan/1');
    await press('Agree and turn on');
    await at('/coach/thread?planChange=1');
  });

  test('offline, Ask the coach is off with a reason, and a question stays in the composer', async () => {
    await grant();
    mockNetwork.online = false;
    await open('/', 'frequency-down');
    await press('Why?');
    await see(/^You’re offline\./);
    expect(screen.getByTestId('ask-coach')).toBeDisabled();
    await testRouter.back('/');
    await pressId('tab-coach');
    await ask('How am I doing?');
    await see('You’re offline, so this wasn’t sent. Nothing is queued.');
    expect(screen.getByTestId('coach-composer')).toHaveDisplayValue('How am I doing?');
    expect(mockAsk).not.toHaveBeenCalled();
  });

  test('a Warning Sign is never sent, is heard once, and Close leaves for an empty thread', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear(); // React Native's stand-in is one mock shared by the whole file.
    await grant();
    await open('/coach');
    await ask('I have chest pain');
    await see(/^This could need urgent care/);
    expect(mockAsk).not.toHaveBeenCalled();
    expect(announce.mock.calls).toEqual([[expect.stringMatching(/^This could need urgent care/)]]);
    await see('This conversation is closed.');
    expect(screen.queryByTestId('coach-composer')).toBeNull();
    await press('Close');
    await waitFor(() => expect(screen.getByTestId('coach-composer')).toBeOnTheScreen());
    await gone(/^This could need urgent care/);
  });

  test('a Warning Sign in a Plan Change thread closes back to that change', async () => {
    await grant();
    await open('/plan/1', 'frequency-down');
    await pressId('ask-coach');
    await ask('I have chest pain');
    await see(/^This could need urgent care/);
    await press('Close');
    await at('/plan/1');
  });

  test('a refused save keeps the question and sends nothing', async () => {
    await grant();
    await open('/coach');
    await refuse('INSERT ON coach_message');
    await ask('How am I doing?');
    await see('Not saved, so nothing was sent. Try again.');
    expect(screen.getByTestId('coach-composer')).toHaveDisplayValue('How am I doing?');
    expect(mockAsk).not.toHaveBeenCalled();
  });

  test('an earlier conversation opens read-only: its card keeps the call and a deleted source is dead', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no phone'));
    await grant();
    await open('/coach', 'coach-threads');
    await press('Earlier conversations');
    await at('/coach/threads');
    await press('How did my last session go?');
    await at('/coach/thread?id=coach-fixture-answered');
    await waitFor(() => expect(button('Source: Full Body, deleted, no longer available')).toBeDisabled());
    await testRouter.back('/coach/threads');
    await press('I get chest pain on the stairs');
    await at('/coach/thread?id=coach-fixture-closed');
    await press('Call 1990');
    await see('The call couldn’t be started from here. Dial the number in the Phone app.');
  });

  test('a conversation that isn’t there says so instead of inviting a question', async () => {
    await grant();
    await open('/coach/thread?id=missing');
    await see('This conversation couldn’t be found.');
    await gone(/^Ask why something changed/);
    expect(screen.queryByTestId('coach-composer')).toBeNull();
  });

  test.each(['/coach/thread', '/coach/thread?planChange=abc', '/coach/thread?planChange=0'])('%s has no thread to show and lands on Coach', async (path) => {
    await open(path);
    await at('/coach');
  });

  test('unreadable conversations are an error with a way back', async () => {
    await db.exec('ALTER TABLE coach_thread RENAME TO hidden');
    await open('/coach');
    await see(/^Couldn’t read this conversation/);
    expect(screen.queryByTestId('coach-composer')).toBeNull();
    await db.exec('ALTER TABLE hidden RENAME TO coach_thread');
    await press('Try again');
    await waitFor(() => expect(screen.getByTestId('coach-composer')).toBeOnTheScreen());
  });
});

describe('Settings and Health Signals', () => {
  test('each row opens its own screen', async () => {
    await open('/settings');
    for (const [name, path] of [
      ['Goal & rate preset', '/settings/target?field=goal'], ['kcal target', '/settings/target?field=kcal'], ['Protein floor', '/settings/target?field=protein'],
      ['Weekly session target', '/program'], ['Sex, age, height and activity', '/settings/profile'], ['What the coach can see', '/coach/context'],
      ['AI proxy', '/settings/proxy'], ['Health Signals', '/settings/signals'], ['Phase 1 report', '/settings/report'], ['About', '/settings/about'],
    ] as const) {
      await press(name);
      await at(path);
      await testRouter.back('/settings');
    }
    await gone('Escalation Card gallery');
  });

  test('unreadable targets say so and can be read again', async () => {
    await open('/settings');
    await waitFor(() => expect(button('kcal target')).toBeOnTheScreen());
    await db.exec('ALTER TABLE plan_version RENAME TO hidden');
    await act(async () => { await queryClient.resetQueries({ queryKey: ['plan'] }); });
    await see('Couldn’t read your targets. Your record hasn’t been changed.');
    await db.exec('ALTER TABLE hidden RENAME TO plan_version');
    await press('Try again');
    await waitFor(() => expect(button('kcal target')).toBeOnTheScreen());
  });

  const weigh = (ago: number) => mockHealthKit.addSample({
    uuid: `00000000-0000-4000-8000-0000000001${String(ago).padStart(2, '0')}`, type: 'bodyMass', value: 80, unit: 'kg',
    startMs: now - ago * day, endMs: now - ago * day, source: { bundleId: 'scale', name: 'Scale' }, sourceRevision: {}, device: null, userEntered: false,
  });
  const refresh = () => act(async () => { screen.getByTestId('signals-list').props.refreshControl.props.onRefresh(); });

  test('a failed connection says so, and a later good refresh takes the message away', async () => {
    weigh(0);
    mockHealthKit.queryFailures.bodyMass = true;
    await open('/settings/signals');
    await press('Connect Apple Health');
    await see(/^Couldn't connect every signal/);
    expect(screen.queryByRole('button', { name: 'Connect Apple Health' })).toBeNull();
    mockHealthKit.queryFailures.bodyMass = false;
    await refresh();
    await waitFor(() => expect(screen.getByTestId('signal-row-bodyMass').props.accessibilityValue.text).toMatch(/^80/));
    await gone(/^Couldn't connect every signal/);
  });

  test('a signal opens its own history; a refused delete keeps it and says so, the next one empties it', async () => {
    weigh(0);
    mockHealthKit.authorizationRequested = true;
    await open('/settings/signals');
    await waitFor(() => expect(screen.getByTestId('signal-row-bodyMass').props.accessibilityValue.text).toMatch(/^80/));
    await pressId('signal-row-bodyMass');
    await at('/settings/signal/bodyMass');
    await refuse('DELETE ON health_sample');
    await press('Delete this signal\'s history');
    await see(/Apple Health keeps its own data/);
    await press('Confirm delete signal history');
    await see(/^Couldn't delete this signal's history/);
    expect(await count('health_sample')).toBe(1);
    await allow();
    await press('Delete this signal\'s history');
    await press('Confirm delete signal history');
    await see(/^No readable samples in this window/);
    expect(await count('health_sample')).toBe(0);
    await gone(/^Couldn't delete this signal's history/);
  });

  test('an unknown signal goes back to the list instead of showing another signal’s data', async () => {
    await open('/settings/signal/bloodPressure');
    await at('/settings/signals');
  });

  test.each([['/settings/signals', 'Health Signals'], ['/settings/signal/hrv', 'HRV']])('%s: an unreadable cache is an error, not an empty one', async (path, title) => {
    await db.exec('ALTER TABLE health_sample RENAME TO hidden');
    await open(path);
    await see(`Couldn’t load cached ${title}. Your record has not been changed.`);
    await db.exec('ALTER TABLE hidden RENAME TO health_sample');
    await press('Retry');
    await waitFor(() => expect(screen.queryByText(/^Couldn’t load cached/)).toBeNull());
    await see(/^No readable samples|not/i);
  });

  test('the Escalation Card gallery opens in a verification build and reports a failed call', async () => {
    mockVerification = true;
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no phone'));
    await open('/settings');
    await press('Escalation Card gallery');
    await at('/settings/safety-gallery');
    await press('Call 1990');
    await see('Couldn\'t start the call. Dial 1990 in the Phone app.');
    await press('Call CCCline (1333)');
    await see('Couldn\'t start the call. Dial 1333 in the Phone app.');
  });

  test('an owner build has no gallery, even by address', async () => {
    await open('/settings/safety-gallery');
    await at('/settings');
  });
});
