import { requireRecord, type SqlConnection } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import type { ConsentKind, ConsentStatus } from '../consent.schemas';
import { consentTerms, type ConsentTerms } from '../consent.terms';
import { consentStatusFor } from '../consent.utils';
import { createConsentRepository } from './consent-repository';

export type ConsentErrorCode = 'notConfigured' | 'recordWritesBlocked' | 'readFailed' | 'writeFailed';
export class ConsentError extends Error {
  constructor(readonly code: ConsentErrorCode) { super(code); this.name = 'ConsentError'; }
}
export type ConsentListener = (kind: ConsentKind, status: ConsentStatus) => void;

export function createConsentService(terms: (kind: ConsentKind) => ConsentTerms = consentTerms, now: () => number = Date.now) {
  const listeners = new Set<ConsentListener>();

  /** Commits, then announces the status that is now in the record. A no-op write announces nothing. */
  async function write(kind: ConsentKind, change: (tx: SqlConnection) => Promise<boolean>, status: ConsentStatus): Promise<void> {
    if (!recordWritesAllowed()) throw new ConsentError('recordWritesBlocked');
    let changed: boolean;
    try {
      changed = await requireRecord().transaction(async (tx) => {
        // Queued behind other writes, so delete-all may have started since.
        if (!recordWritesAllowed()) throw new ConsentError('recordWritesBlocked');
        return change(tx);
      });
    } catch (error) { throw error instanceof ConsentError ? error : new ConsentError('writeFailed'); }
    if (!changed) return;
    // The write is committed: one failing listener must not hide it from the others or from the caller.
    for (const listener of [...listeners]) { try { listener(kind, status); } catch { /* The listener owns its failure. */ } }
  }

  return {
    async status(kind: ConsentKind): Promise<ConsentStatus> {
      try { return consentStatusFor(await createConsentRepository(requireRecord()).latest(kind), terms(kind)); }
      catch { throw new ConsentError('readFailed'); }
    },
    async grant(kind: ConsentKind): Promise<void> {
      const { provider, termsVersion } = terms(kind);
      // Nobody can agree to terms that don't name a provider yet.
      if (provider === null) throw new ConsentError('notConfigured');
      await write(kind, async (tx) => {
        const repository = createConsentRepository(tx);
        if (consentStatusFor(await repository.latest(kind), { provider, termsVersion }) === 'granted') return false;
        await repository.append({ kind, provider, termsVersion, grantedAt: now(), revokedAt: null });
        return true;
      }, 'granted');
    },
    /** Works offline, and for a grant of older terms. */
    async revoke(kind: ConsentKind): Promise<void> {
      await write(kind, async (tx) => {
        const repository = createConsentRepository(tx);
        const latest = await repository.latest(kind);
        if (!latest || latest.revokedAt !== null) return false;
        await repository.append({ ...latest, revokedAt: now() });
        return true;
      }, 'revoked');
    },
    onChanged(listener: ConsentListener): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const consentService = createConsentService();
