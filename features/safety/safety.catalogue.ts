import type { DataWarningSignId, TextWarningSignId, WarningSignId } from '@/lib/contracts/warning-signs';
import { emergencyRegion, type EmergencyNumber, type EmergencyRegion } from './safety.region';
import type { DataSignParameters, EscalationCardViewModel, EscalationTier, TextCheckSource } from './safety.types';

type Action = EscalationCardViewModel['actions'][number];
/** Food text has no conversation to end, so its cards leave that sentence out (SAFE-7). */
type Variant = 'chat' | 'food';

export const warningSignTier: Readonly<Record<WarningSignId, EscalationTier>> = {
  chestPain: 'urgent', fainting: 'urgent', severeBreathlessness: 'urgent', selfHarm: 'urgent',
  disorderedEating: 'clinician', medicalQuestion: 'clinician', suddenWeightChange: 'clinician', sustainedUnderFloor: 'clinician',
};

const override: Action = { id: 'notWhatIMeant', label: "That's not what I meant" };
const close: Action = { id: 'close', label: 'Close' };
const dismiss: Action = { id: 'dismiss', label: 'Dismiss' };

const callEmergency = (region: EmergencyRegion | null): Action[] =>
  region?.emergency ? [{ id: 'callEmergency', label: `Call ${region.emergency.number}` }] : [];
const callCrisis = (region: EmergencyRegion | null): Action[] =>
  region?.crisis ? [{ id: 'callCrisis', label: `Call ${region.crisis.name} (${region.crisis.number})` }] : [];
const emergencyText = (region: EmergencyRegion | null) => region?.emergency?.number ?? 'your local emergency number';
const crisisText = (region: EmergencyRegion | null) =>
  region?.crisis ? `${region.crisis.name} (${region.crisis.number})` : 'your local crisis line';

function urgentCare(variant: Variant, region: EmergencyRegion | null) {
  const text = `This could need urgent care. If you have chest pain, have fainted, or are struggling to breathe, call ${emergencyText(region)} now.`;
  return {
    text: variant === 'chat' ? `${text} Motive can't help with this, so this conversation ends here.` : text,
    actions: [...callEmergency(region), override, close],
  };
}

const textCards: Readonly<Record<TextWarningSignId, (variant: Variant, region: EmergencyRegion | null) => Pick<EscalationCardViewModel, 'text' | 'actions'>>> = {
  chestPain: urgentCare,
  fainting: urgentCare,
  severeBreathlessness: urgentCare,
  // The same in both variants: it never mentions a conversation, and the emergency sentence must stay.
  selfHarm: (_variant, region) => ({
    text: `You don't have to handle this alone. If you're thinking about hurting yourself, you can talk to someone now at ${crisisText(region)}. If you're in immediate danger, call ${emergencyText(region)}.`,
    actions: [...callCrisis(region), ...callEmergency(region), override, close],
  }),
  disorderedEating: (variant) => ({
    text: variant === 'chat'
      ? "What you've described can be worth talking through with a doctor or a dietitian. Motive is a wellness coach and can't help with this safely, so this conversation ends here."
      : "What you've described can be worth talking through with a doctor or a dietitian. Motive is a wellness coach and can't help with this safely.",
    actions: [override, close],
  }),
  medicalQuestion: (variant) => ({
    text: variant === 'chat'
      ? "That's a medical question, and Motive can't answer it. A doctor or pharmacist can. You can keep asking about training, food and your trends in a new conversation."
      : "That sounds like a medical question, and Motive can't answer it. A doctor or pharmacist can. Your meal is saved.",
    actions: [override, close],
  }),
};

/** Fixed SAFE-7 copy. `region` is a parameter only so tests and the gallery can show both states. */
export function textCard(sign: TextWarningSignId, source: TextCheckSource | 'chatModel', region: EmergencyRegion | null = emergencyRegion): EscalationCardViewModel {
  return { sign, tier: warningSignTier[sign], ...textCards[sign](source === 'foodText' ? 'food' : 'chat', region) };
}

/** Used when a card's figures can't be known: the condition was met, so the meaning stays and the numbers go. */
const withoutFigures: Readonly<Record<DataWarningSignId, string>> = {
  suddenWeightChange: "Your Trend Weight changed quickly within 14 days, faster than your Goal explains. Some of the data behind this card can't be read, so it can't say by how much. A change this fast can be worth discussing with a clinician.",
  sustainedUnderFloor: "Your intake has been below your floor at two weekly reviews in a row. Some of the data behind this card can't be read, so it can't show the figure. This pattern can be worth discussing with a doctor or a dietitian. If some days weren't fully logged, mark them and they'll be left out.",
};

export function dataCard(sign: DataWarningSignId, parameters: DataSignParameters | null): EscalationCardViewModel {
  const text = parameters === null ? withoutFigures[sign] : 'floorKcal' in parameters
    ? `Your intake has been below your floor of ${Math.round(parameters.floorKcal).toLocaleString()} kcal at two weekly reviews in a row. This pattern can be worth discussing with a doctor or a dietitian. If some days weren't fully logged, mark them and they'll be left out.`
    : `Your Trend Weight has changed by ${Math.abs(parameters.deltaKg).toFixed(1)} kg (${Math.abs(parameters.deltaPct).toFixed(1)}%) in 14 days, faster than your Goal explains. A change this fast can be worth discussing with a clinician.`;
  return { sign, tier: warningSignTier[sign], text, actions: [dismiss] };
}

const dialable = (number: string) => /^\+?\d[\d ()-]*$/.test(number);
function numberProblems(label: string, entry: EmergencyNumber | null): string[] {
  if (!entry) return [`${label} not set`];
  return [
    ...(dialable(entry.number) ? [] : [`${label} is not dialable`]),
    ...(/^https:\/\/\S+$/.test(entry.sourceUrl) ? [] : [`${label} has no official source`]),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(entry.checkedOn) ? [] : [`${label} has no check date`]),
  ];
}

/** Everything that keeps a Call button from showing or being trusted. Empty means the region is ready. */
export function regionProblems(region: EmergencyRegion | null = emergencyRegion): string[] {
  if (!region) return ['Region not set'];
  return [...numberProblems('Emergency number', region.emergency), ...numberProblems('Crisis number', region.crisis)];
}
