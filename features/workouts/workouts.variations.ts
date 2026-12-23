export interface SetValues { loadKg: number | null; reps: number }

export type VariationReason =
  | { kind: 'last-session' }
  | { kind: 'previous-set' }
  | { kind: 'reps'; delta: number }
  | { kind: 'load'; deltaKg: number };

export interface SetVariation extends SetValues { reason: VariationReason }

const round = (value: number) => Math.round(value * 100) / 100;
const keyOf = ({ loadKg, reps }: SetValues) => `${loadKg === null ? 'bodyweight' : round(loadKg)}:${reps}`;

/**
 * The likely alternatives to the set being suggested, most likely first: what was actually done last
 * session, a repeat of the previous set, then one rep and one increment either way (TRN-3). Values equal
 * to the suggestion or to each other appear once. Pure.
 */
export function setVariations({ suggested, lastSession, previousSet, incrementKg, limit = 4 }: {
  suggested: SetValues;
  lastSession: SetValues | null;
  previousSet: SetValues | null;
  /** 0 for bodyweight exercises, which have no load to step. */
  incrementKg: number;
  limit?: number;
}): SetVariation[] {
  const { loadKg, reps } = suggested;
  const candidates: SetVariation[] = [];
  if (lastSession) candidates.push({ loadKg: lastSession.loadKg, reps: lastSession.reps, reason: { kind: 'last-session' } });
  if (previousSet) candidates.push({ loadKg: previousSet.loadKg, reps: previousSet.reps, reason: { kind: 'previous-set' } });
  for (const delta of [-1, 1]) candidates.push({ loadKg, reps: reps + delta, reason: { kind: 'reps', delta } });
  if (loadKg !== null) {
    for (const deltaKg of [incrementKg, -incrementKg]) candidates.push({ loadKg: round(loadKg + deltaKg), reps, reason: { kind: 'load', deltaKg } });
  }
  const seen = new Set([keyOf(suggested)]);
  return candidates.filter((candidate) => {
    const possible = candidate.reps >= 1 && (candidate.loadKg === null || candidate.loadKg > 0 || candidate.reason.kind !== 'load');
    if (!possible || seen.has(keyOf(candidate))) return false;
    seen.add(keyOf(candidate));
    return true;
  }).slice(0, limit);
}
