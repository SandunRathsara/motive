import { AccessibilityInfo } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { EscalationCardViewModel } from '@/features/safety';
import { EscalationCard } from './EscalationCard';

const urgent: EscalationCardViewModel = {
  sign: 'selfHarm', tier: 'urgent', text: "You don't have to handle this alone.",
  actions: [{ id: 'callCrisis', label: 'Call Helpline (777)' }, { id: 'callEmergency', label: 'Call 555' }, { id: 'notWhatIMeant', label: "That's not what I meant" }, { id: 'close', label: 'Close' }],
};
const clinician: EscalationCardViewModel = {
  sign: 'medicalQuestion', tier: 'clinician', text: "That's a medical question.", actions: [{ id: 'notWhatIMeant', label: "That's not what I meant" }, { id: 'close', label: 'Close' }],
};
const data: EscalationCardViewModel = { sign: 'suddenWeightChange', tier: 'clinician', text: 'Your Trend Weight has changed.', actions: [{ id: 'dismiss', label: 'Dismiss' }] };
let announce: jest.SpyInstance;
beforeEach(() => { announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {}); announce.mockClear(); });
afterEach(() => jest.restoreAllMocks());

test.each([['urgent', urgent], ['clinician', clinician], ['data', data]] as const)('the %s card is an announced alert with exactly its own labelled actions', async (_name, model) => {
  const onAction = jest.fn();
  await render(<EscalationCard model={model} onAction={onAction} />);
  expect(screen.getByRole('alert')).toHaveTextContent(model.text);
  expect(announce.mock.calls).toEqual([[model.text]]);
  expect(screen.getAllByRole('button').map((button) => button.props.accessibilityLabel)).toEqual(model.actions.map(({ label }) => label));
  for (const { label } of model.actions) await fireEvent.press(screen.getByRole('button', { name: label }));
  expect(onAction.mock.calls).toEqual(model.actions.map(({ id }) => [id]));
});

test('a busy card keeps its text and refuses taps; an error is shown under the actions', async () => {
  const onAction = jest.fn();
  await render(<EscalationCard model={data} onAction={onAction} busy errorText="Couldn't dismiss this card. Try again." announce={false} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
  expect(onAction).not.toHaveBeenCalled();
  expect(screen.getByText("Couldn't dismiss this card. Try again.")).toBeOnTheScreen();
  expect(announce).not.toHaveBeenCalledWith(data.text);
});
