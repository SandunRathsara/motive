import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConsentKind, ConsentStatus } from '../consent.schemas';
import { consentTerms, type ConsentTerms } from '../consent.terms';
import { ConsentError, consentService, type ConsentErrorCode } from '../services/consent-service';
import { consentKeys } from './query-keys';

export interface ConsentViewModel {
  kind: ConsentKind; status: ConsentStatus | 'loading'; terms: ConsentTerms; busy: boolean; errorText: string | null;
  grant: () => Promise<boolean>; revoke: () => Promise<boolean>;
}

const readFailed = 'Couldn’t read your choice. Nothing is sent until it can be read.';
const errorCopy: Record<ConsentErrorCode, string> = {
  notConfigured: 'No AI provider is set up in this build, so this can’t be turned on.',
  recordWritesBlocked: 'Your record is busy, so your choice wasn’t saved. Try again.',
  writeFailed: 'Your choice wasn’t saved. Try again.',
  readFailed,
};

export function useConsent(kind: ConsentKind): ConsentViewModel {
  const client = useQueryClient();
  const query = useQuery({ queryKey: consentKeys.status(kind), queryFn: () => consentService.status(kind) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ConsentErrorCode | null>(null);
  const running = useRef(false);
  // Covers this hook's own writes and any made elsewhere.
  useEffect(() => consentService.onChanged((changed, status) => {
    client.setQueryData<ConsentStatus>(consentKeys.status(changed), status);
  }), [client]);

  const run = async (work: () => Promise<void>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (failure) {
      setError(failure instanceof ConsentError ? failure.code : 'writeFailed');
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return {
    kind, busy, terms: consentTerms(kind),
    // A failed read is never shown as granted, matching what the transport enforces.
    status: query.isError ? 'notAsked' : query.data ?? 'loading',
    errorText: error ? errorCopy[error] : query.isError ? readFailed : null,
    grant: () => run(() => consentService.grant(kind)),
    revoke: () => run(() => consentService.revoke(kind)),
  };
}
