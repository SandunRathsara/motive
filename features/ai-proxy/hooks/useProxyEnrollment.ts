import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ProxyError } from '@/lib/contracts/ai-proxy';
import { ProxyKeyError } from '@/lib/native/proxy-key';
import {
  enrolledResult, failedResult, formatFingerprint, keyFailureText,
  type ProxyConnectionResult, type ProxyConnectionView, type ProxyKeyView,
} from '../ai-proxy.view-models';
import { proxyKey, proxyTransport } from '../services/proxy';
import { sharePublicKey } from '../services/share-public-key';
import { aiProxyKeys } from './query-keys';

export interface ProxyEnrollmentViewModel {
  key: ProxyKeyView;
  connection: ProxyConnectionView;
  shareErrorText: string | null;
  retryKey: () => void;
  share: () => Promise<void>;
  check: () => void;
}

async function checkConnection(): Promise<ProxyConnectionResult> {
  try { return enrolledResult((await proxyTransport.check()).clockOffMs); }
  catch (error) { return failedResult(error instanceof ProxyError ? error.code : 'upstream'); }
}

/** Enrollment status is ephemeral request state: it is never stored, because only the Worker knows it. */
export function useProxyEnrollment(): ProxyEnrollmentViewModel {
  const keyQuery = useQuery({ queryKey: aiProxyKeys.key, queryFn: () => proxyKey.load() });
  const connection = useMutation({ mutationKey: aiProxyKeys.check, mutationFn: checkConnection });
  const [shareFailed, setShareFailed] = useState(false);
  const loaded = keyQuery.data;
  return {
    key: loaded ? { state: 'ready', fingerprint: formatFingerprint(loaded.fingerprint), software: loaded.software }
      : keyQuery.isFetching ? { state: 'loading' }
        : { state: 'failed', text: keyFailureText(keyQuery.error instanceof ProxyKeyError ? keyQuery.error.code : 'failed') },
    connection: connection.isPending ? { state: 'checking' } : connection.data ? { state: 'done', ...connection.data } : { state: 'idle' },
    shareErrorText: shareFailed ? 'Couldn’t open the share sheet. Try again.' : null,
    retryKey: () => { void keyQuery.refetch(); },
    share: async () => { if (loaded) setShareFailed(!await sharePublicKey(loaded.publicKey)); },
    check: () => { if (loaded && !connection.isPending) connection.mutate(); },
  };
}
