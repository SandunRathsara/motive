import { z } from 'zod';
import { budgetFor, type Env } from './env';
import { WorkerError } from './errors';
import type { ProxyGuard } from './guard';

export const adminPath = '/v1/admin';
const adminRequestSchema = z.object({ action: z.enum(['status', 'disable', 'enable']) }).strict();

/** The kill switch takes effect on the next request, with no redeploy. Every action answers with the resulting state. */
export async function runAdmin(json: unknown, env: Env, guard: DurableObjectStub<ProxyGuard>): Promise<object> {
  const parsed = adminRequestSchema.safeParse(json);
  if (!parsed.success) throw new WorkerError('invalidRequest');
  if (parsed.data.action !== 'status') await guard.setDisabled(parsed.data.action === 'disable');
  const { capMicroUsd, period } = budgetFor(env, Date.now());
  const [disabled, spend] = await Promise.all([guard.isDisabled(), guard.spend(period)]);
  return { disabled, period, billedUsd: spend.billedMicroUsd / 1_000_000, capUsd: capMicroUsd / 1_000_000 };
}
