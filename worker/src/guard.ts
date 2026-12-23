import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

export interface Spend { period: string; billedMicroUsd: number }
export type Reservation = 'reserved' | 'capReached' | 'disabled';

/**
 * The proxy's only state: used nonces, the period's billed cost and the kill switch (AI-1). Exactly these three keys.
 * Methods are synchronous, so each one is atomic.
 */
export class ProxyGuard extends DurableObject<Env> {
  isDisabled(): boolean { return this.ctx.storage.kv.get<boolean>('killSwitch') === true; }

  setDisabled(disabled: boolean): void { this.ctx.storage.kv.put('killSwitch', disabled); }

  /** False when the nonce was already used. Expired nonces are dropped here: their timestamps no longer pass. */
  claimNonce(nonce: string, expiresAtMs: number): boolean {
    const now = Date.now();
    const used = Object.entries(this.ctx.storage.kv.get<Record<string, number>>('nonces') ?? {}).filter(([, expiry]) => expiry > now);
    if (used.some(([value]) => value === nonce)) return false;
    this.ctx.storage.kv.put('nonces', Object.fromEntries([...used, [nonce, expiresAtMs]]));
    return true;
  }

  spend(period: string): Spend {
    const stored = this.ctx.storage.kv.get<Spend>('spend');
    return stored?.period === period ? stored : { period, billedMicroUsd: 0 };
  }

  /**
   * Counts the worst case as billed before the call. If the Worker dies before `settle`, the worst case stands,
   * so spend can be overstated but never understated.
   */
  reserve(period: string, amountMicroUsd: number, capMicroUsd: number): Reservation {
    if (this.isDisabled()) return 'disabled';
    const { billedMicroUsd } = this.spend(period);
    if (billedMicroUsd + amountMicroUsd > capMicroUsd) return 'capReached';
    this.ctx.storage.kv.put('spend', { period, billedMicroUsd: billedMicroUsd + amountMicroUsd } satisfies Spend);
    return 'reserved';
  }

  /** Replaces a reservation with what was billed. One from a period that has since ended has nothing left to correct. */
  settle(period: string, reservedMicroUsd: number, actualMicroUsd: number): void {
    const stored = this.ctx.storage.kv.get<Spend>('spend');
    if (stored?.period !== period) return;
    this.ctx.storage.kv.put('spend', { period, billedMicroUsd: Math.max(0, stored.billedMicroUsd - reservedMicroUsd + actualMicroUsd) } satisfies Spend);
  }
}
