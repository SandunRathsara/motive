import type { EraseParticipant } from '@/lib/contracts/erase-participant';
import { proxyKey, proxyTransport } from './proxy';

/** Slice 7 decision 7: delete-all destroys the signing key. The next use makes a new one, which is not enrolled. */
export const aiProxyEraseParticipant: EraseParticipant = {
  key: 'aiProxy', owner: 'ai-proxy',
  // The lifecycle already refuses new sends, so nothing can recreate the key after this.
  async quiesce() { proxyTransport.cancelAll(); },
  async reset() { await proxyKey.destroy(); },
  async isClear() { return !await proxyKey.exists(); },
};
