import { z } from 'zod';
import { runOpenReviews } from '@/features/reviews';
import { parseRows, requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { verificationScenarios } from '../verification.registry';

export { verificationScenarios };

export class VerificationLoadError extends Error {
  constructor(readonly code: 'unknownScenario' | 'recordNotFresh' | 'writesBlocked') { super(code); this.name = 'VerificationLoadError'; }
}

/** Written by onboarding, migrations, app launches or a Health permission check: they hold no logged data. */
const setupTables = ['profile', 'starting_estimate', 'plan_version', 'exercise_library', 'gate_metric', 'signal_availability', 'health_sync_anchor'];
const tableRowSchema = z.object({ name: z.string().regex(/^\w+$/) }).strict();

/** Fixtures never mix with real data (§10b): only Plan v1 may exist, and every other table must be empty. */
async function assertFreshRecord(tx: SqlConnection): Promise<void> {
  const tables = parseRows(tableRowSchema, await tx.getAll("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'"));
  const versions = await tx.getAll('SELECT number FROM plan_version');
  if (tables.skippedCount || versions.length !== 1) throw new VerificationLoadError('recordNotFresh');
  for (const { name } of tables.rows) {
    if (setupTables.includes(name)) continue;
    if (await tx.getFirst(`SELECT 1 AS found FROM "${name}" LIMIT 1`)) throw new VerificationLoadError('recordNotFresh');
  }
}

/** Seeds one scenario in one transaction, then runs the due reviews as the next app open would. */
export async function loadVerificationScenario(id: string, options: { connection?: SqlExecutor; now?: number } = {}): Promise<void> {
  const now = options.now ?? Date.now();
  const scenario = verificationScenarios.find((candidate) => candidate.id === id);
  if (!scenario) throw new VerificationLoadError('unknownScenario');
  if (!recordWritesAllowed()) throw new VerificationLoadError('writesBlocked');
  await (options.connection ?? requireRecord()).transaction(async (tx) => {
    await assertFreshRecord(tx);
    await scenario.load(tx, now);
  });
  await runOpenReviews(now);
  // Invalidated, not cleared: clearing would unmount the app behind the onboarding gate.
  await queryClient.invalidateQueries();
}
