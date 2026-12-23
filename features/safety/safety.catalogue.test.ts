import { dataWarningSignIds, textWarningSignIds, warningSignIds } from '@/lib/contracts/warning-signs';
import { dataCard, regionProblems, textCard, warningSignTier } from './safety.catalogue';
import { emergencyRegion, type EmergencyRegion } from './safety.region';

const region: EmergencyRegion = {
  country: 'Testland',
  emergency: { number: '555', sourceUrl: 'https://example.org/emergency', checkedOn: '2026-12-23' },
  crisis: { name: 'Helpline', number: '777', sourceUrl: 'https://example.org/crisis', checkedOn: '2026-12-23' },
};
const labels = (card: ReturnType<typeof textCard>) => card.actions.map(({ label }) => label);

test('tiers follow SAFE-2', () => {
  expect(warningSignIds.filter((sign) => warningSignTier[sign] === 'urgent')).toEqual(['chestPain', 'fainting', 'severeBreathlessness', 'selfHarm']);
});

test('urgent cards name the region number and offer the call first', () => {
  for (const sign of ['chestPain', 'fainting', 'severeBreathlessness'] as const) {
    const card = textCard(sign, 'chatMatcher', region);
    expect(card).toMatchObject({ sign, tier: 'urgent' });
    expect(card.text).toBe("This could need urgent care. If you have chest pain, have fainted, or are struggling to breathe, call 555 now. Motive can't help with this, so this conversation ends here.");
    expect(card.actions.map(({ id }) => id)).toEqual(['callEmergency', 'notWhatIMeant', 'close']);
  }
  expect(labels(textCard('selfHarm', 'chatModel', region))).toEqual(['Call Helpline (777)', 'Call 555', "That's not what I meant", 'Close']);
  expect(textCard('selfHarm', 'chatModel', region).text)
    .toBe("You don't have to handle this alone. If you're thinking about hurting yourself, you can talk to someone now at Helpline (777). If you're in immediate danger, call 555.");
});

test('clinician text cards offer the override and Close only', () => {
  for (const sign of ['disorderedEating', 'medicalQuestion'] as const) {
    expect(textCard(sign, 'chatMatcher', region)).toMatchObject({ tier: 'clinician', actions: [{ id: 'notWhatIMeant' }, { id: 'close' }] });
  }
});

test('food cards never mention a conversation, and keep the same actions', () => {
  for (const sign of textWarningSignIds) {
    expect(textCard(sign, 'foodText', region).text).not.toMatch(/conversation/);
    expect(textCard(sign, 'foodText', region).actions).toEqual(textCard(sign, 'chatMatcher', region).actions);
  }
  expect(textCard('medicalQuestion', 'foodText', region).text).toMatch(/Your meal is saved\.$/);
});

test.each([
  ['no region', null, 'your local emergency number', 'your local crisis line', ['notWhatIMeant', 'close']],
  ['no emergency number', { ...region, emergency: null }, 'your local emergency number', 'Helpline (777)', ['callCrisis', 'notWhatIMeant', 'close']],
  ['no crisis number', { ...region, crisis: null }, '555', 'your local crisis line', ['callEmergency', 'notWhatIMeant', 'close']],
] as const)('%s keeps the meaning with generic wording and drops only its Call button', (_name, value, emergency, crisis, actions) => {
  const card = textCard('selfHarm', 'chatMatcher', value);
  expect(card.text).toContain(`call ${emergency}.`);
  expect(card.text).toContain(`now at ${crisis}.`);
  expect(card.actions.map(({ id }) => id)).toEqual(actions);
});

test('data cards state the measured change without a sign and offer Dismiss only', () => {
  expect(dataCard('suddenWeightChange', { deltaKg: -3.2, deltaPct: -4 })).toEqual({
    sign: 'suddenWeightChange', tier: 'clinician', actions: [{ id: 'dismiss', label: 'Dismiss' }],
    text: 'Your Trend Weight has changed by 3.2 kg (4.0%) in 14 days, faster than your Goal explains. A change this fast can be worth discussing with a clinician.',
  });
  expect(dataCard('sustainedUnderFloor', { floorKcal: 1755 }).text).toContain('1,755 kcal');
  for (const sign of dataWarningSignIds) expect(warningSignTier[sign]).toBe('clinician');
});

test('data cards without known figures keep their meaning and Dismiss, and state no number of their own', () => {
  for (const sign of dataWarningSignIds) {
    const card = dataCard(sign, null);
    expect(card).toMatchObject({ sign, tier: 'clinician', actions: [{ id: 'dismiss' }] });
    expect(card.text).toMatch(/can't be read.*can be worth discussing with a /);
    expect(card.text.replace('within 14 days', '')).not.toMatch(/\d/);
  }
});

test('the region check names every problem; the shipped region has none', () => {
  expect(regionProblems(null)).toEqual(['Region not set']);
  expect(regionProblems({ ...region, crisis: null })).toEqual(['Crisis number not set']);
  expect(regionProblems({ ...region, emergency: { number: 'call us', sourceUrl: 'http://x', checkedOn: 'today' } }))
    .toEqual(['Emergency number is not dialable', 'Emergency number has no official source', 'Emergency number has no check date']);
  expect(regionProblems(emergencyRegion)).toEqual([]);
});
