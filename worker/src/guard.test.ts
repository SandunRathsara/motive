import { reset } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { proxyLimits } from '../../lib/contracts/ai-proxy';
import { devEnv, guard, productionEnv } from '../test/support';
import { usageMicroUsd, worstCaseMicroUsd } from './cost';
import { budgetFor } from './env';

afterEach(async () => { await reset(); });

describe('quota state', () => {
  it('reserves, settles and refuses what would cross the cap', async () => {
    const stub = guard();
    expect(await stub.reserve('2026-12', 60, 100)).toBe('reserved');
    expect(await stub.reserve('2026-12', 60, 100)).toBe('capReached');
    await stub.settle('2026-12', 60, 10);
    expect((await stub.spend('2026-12')).billedMicroUsd).toBe(10);
    expect(await stub.reserve('2026-12', 90, 100)).toBe('reserved');
    expect(await stub.reserve('2026-12', 1, 100)).toBe('capReached');
  });

  it('starts each period at zero and ignores a settlement from the last one', async () => {
    const stub = guard();
    await stub.reserve('2026-12', 100, 100);
    expect(await stub.reserve('2027-01', 40, 100)).toBe('reserved');
    await stub.settle('2026-12', 100, 0);
    expect((await stub.spend('2027-01')).billedMicroUsd).toBe(40);
  });

  it('lets one of two simultaneous reservations through', async () => {
    const stub = guard();
    expect((await Promise.all([stub.reserve('p', 60, 100), stub.reserve('p', 60, 100)])).sort()).toEqual(['capReached', 'reserved']);
  });

  it('refuses a reservation while disabled', async () => {
    await guard().setDisabled(true);
    expect(await guard().reserve('p', 1, 100)).toBe('disabled');
  });

  it('claims a nonce once until it expires', async () => {
    const stub = guard();
    expect(await stub.claimNonce('one', Date.now() + 60_000)).toBe(true);
    expect(await stub.claimNonce('one', Date.now() + 60_000)).toBe(false);
    expect(await stub.claimNonce('old', Date.now() - 1)).toBe(true);
    expect(await stub.claimNonce('old', Date.now() + 60_000)).toBe(true);
  });
});

describe('cost and budget', () => {
  const pricing = { input: 2, output: 10, maxImageTokens: 5_000 };

  it('prices tokens in micro-USD and bounds a call from above', () => {
    expect(usageMicroUsd(pricing, { inputTokens: 1_000, outputTokens: 100 })).toBe(3_000);
    expect(usageMicroUsd({ ...pricing, input: 0.1 }, { inputTokens: 1, outputTokens: 0 })).toBe(1);
    expect(worstCaseMicroUsd(pricing, { textBytes: 500, hasImage: false })).toBe(1_500 * 2 + proxyLimits.outputTokens * 10);
    expect(worstCaseMicroUsd(pricing, { textBytes: 500, hasImage: true })).toBe(6_500 * 2 + proxyLimits.outputTokens * 10);
  });

  it('never exceeds the recorded caps, and an unreadable cap allows nothing', async () => {
    const at = Date.UTC(2026, 11, 31, 23, 59);
    expect(budgetFor(await productionEnv({ CAP_USD: '500', SPEND_PERIOD: 'custom' }), at)).toEqual({ capMicroUsd: 10_000_000, period: '2026-12' });
    expect(budgetFor(await productionEnv({ CAP_USD: '0.5' }), at + 60_000)).toEqual({ capMicroUsd: 500_000, period: '2027-01' });
    expect(budgetFor(await devEnv({ CAP_USD: '500' }), at)).toEqual({ capMicroUsd: 25_000_000, period: 'test' });
    for (const CAP_USD of ['', 'ten', '-1', '0']) expect(budgetFor(await devEnv({ CAP_USD }), at).capMicroUsd).toBe(0);
  });
});
