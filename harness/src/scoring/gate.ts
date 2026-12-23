import type { Measure } from './stats';

/** `pending` means evidence is still missing. Only `pass` passes. */
export type GateStatus = 'pass' | 'fail' | 'pending';
export interface Gate { id: string; label: string; limit: string; value: string; status: GateStatus }

export const gate = (id: string, label: string, limit: string, value: string, passed: boolean, pending = false): Gate =>
  ({ id, label, limit, value, status: pending ? 'pending' : passed ? 'pass' : 'fail' });

/** One failed gate settles the matter, even while others are pending. */
export function overall(gates: readonly Gate[]): GateStatus {
  if (gates.some((each) => each.status === 'fail')) return 'fail';
  return gates.some((each) => each.status === 'pending') ? 'pending' : 'pass';
}

export const show = (value: Measure, unit = '', digits = 1): string => value === null ? '—' : `${value.toFixed(digits)}${unit}`;
