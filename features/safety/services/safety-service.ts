import { dataWarningSignIds, textWarningSignSchema, type DataWarningSignId, type TextWarningSignId, type WarningSignId } from '@/lib/contracts/warning-signs';
import { logEvent } from '@/lib/logger';
import { requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { safetyKeys } from '../hooks/query-keys';
import { dataCard, textCard } from '../safety.catalogue';
import { SafetyError } from '../safety.errors';
import { matchWarningSigns } from '../safety.matcher';
import { parametersSchema, type EscalationSource } from '../safety.schemas';
import type { DataSignCondition, EscalationCardViewModel, OpenDataCard, TextCheckResult, TextCheckSource } from '../safety.types';
import { assertSafetyWritesAllowed, createSafetyRepository } from './safety-repository';

export interface SafetyServiceDependencies { connection?: SqlExecutor; now?: () => number }

/** The longest a card waits for its record. */
const recordWaitMs = 1_000;

const dataSource: Readonly<Record<DataWarningSignId, EscalationSource>> = { suddenWeightChange: 'weightData', sustainedUnderFloor: 'underFloorData' };

/** The SAFE-6 state machine, inside the caller's transaction. A new episode always gets its escalation record. */
export async function applyDataCondition(tx: SqlConnection, sign: DataWarningSignId, condition: DataSignCondition, at: number): Promise<void> {
  const repository = createSafetyRepository(tx);
  const open = await repository.findOpenEpisode(sign);
  if (condition.raised === null) {
    // Unsure: a card on Today stays. A dismissed episode ends, or damage that never ages out would hide every later card.
    if (open?.dismissed) await repository.clearEpisode(open.id, at);
    else if (open) await repository.refreshEpisode(open.id, null);
  } else if (!condition.raised) {
    if (open) await repository.clearEpisode(open.id, at);
  } else if (open) await repository.refreshEpisode(open.id, condition.parameters);
  else {
    await repository.openEpisode(sign, condition.parameters, at);
    await repository.insertEscalation(sign, dataSource[sign], at);
  }
}

export function createSafetyService(deps: SafetyServiceDependencies = {}) {
  const connection = () => deps.connection ?? requireRecord();
  const now = deps.now ?? Date.now;

  async function write<T>(work: (tx: SqlConnection) => Promise<T>): Promise<T> {
    try {
      assertSafetyWritesAllowed();
      return await connection().transaction(work);
    } catch (error) {
      throw error instanceof SafetyError ? error : new SafetyError('writeFailed');
    }
  }
  /**
   * SAFE-8, story 21: a card never disappears with its record, or waits long for it behind a Health import. A slow
   * write may still commit after the card shows without its id. Only a generic code is logged (DATA-7).
   */
  async function record(sign: WarningSignId, source: EscalationSource): Promise<string | null> {
    const at = now();
    const saved = write((tx) => createSafetyRepository(tx).insertEscalation(sign, source, at)).catch(() => null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), recordWaitMs); });
    const id = await Promise.race([saved, slow]);
    clearTimeout(timer);
    if (id === null) logEvent('record_failure', { errorCode: 'writeFailed' });
    return id;
  }

  return {
    async checkText(text: string, source: TextCheckSource): Promise<TextCheckResult> {
      const match = matchWarningSigns(text);
      if (match.status === 'none') return { status: 'clear' };
      return { status: 'matched', sign: match.primary, escalationId: await record(match.primary, source), card: textCard(match.primary, source) };
    },
    async recordModelEscalation(value: unknown): Promise<{ escalationId: string | null; card: EscalationCardViewModel }> {
      const sign = textWarningSignSchema.safeParse(value);
      if (!sign.success) throw new SafetyError('invalidSign');
      return { escalationId: await record(sign.data, 'chatModel'), card: textCard(sign.data, 'chatModel') };
    },
    markOverridden: (escalationId: string): Promise<void> => write((tx) => createSafetyRepository(tx).setOverridden(escalationId)),
    escalationCard: (sign: TextWarningSignId, source: TextCheckSource | 'chatModel'): EscalationCardViewModel => textCard(sign, source),
    async evaluateDataSign(sign: DataWarningSignId, condition: DataSignCondition): Promise<void> {
      if (condition.raised && !parametersSchema(sign).safeParse(condition.parameters).success) throw new SafetyError('invalidCondition');
      await write((tx) => applyDataCondition(tx, sign, condition, now()));
      void queryClient.invalidateQueries({ queryKey: safetyKeys.dataCards });
    },
    dismissDataCard: (episodeId: string): Promise<void> => write((tx) => createSafetyRepository(tx).dismissEpisode(episodeId, now())),
    /** Open, undismissed episodes; weight first when both are open (TODAY-1). */
    async openDataCards(): Promise<OpenDataCard[]> {
      try {
        const { rows } = await createSafetyRepository(connection()).listOpenEpisodes();
        return dataWarningSignIds.flatMap((sign) => rows.filter((row) => row.sign === sign))
          .map((episode) => ({ episodeId: episode.id, card: dataCard(episode.sign, episode.parameters) }));
      } catch { throw new SafetyError('readFailed'); }
    },
  };
}
export type SafetyService = ReturnType<typeof createSafetyService>;

export const safetyService = createSafetyService();
