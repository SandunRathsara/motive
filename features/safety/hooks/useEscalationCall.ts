import { useState } from 'react';
import { emergencyRegion } from '../safety.region';
import type { DialTarget } from '../safety.types';
import { dial } from '../services/dialer';

function dialByHandText(target: DialTarget): string {
  const number = emergencyRegion?.[target]?.number;
  return number ? `Couldn't start the call. Dial ${number} in the Phone app.` : "Couldn't start the call. Dial the number in the Phone app.";
}

/** Backs both Call buttons. If the call prompt can't open, the number is still there to dial by hand. */
export function useEscalationCall() {
  const [errorText, setErrorText] = useState<string | null>(null);
  async function call(target: DialTarget): Promise<void> {
    setErrorText(null);
    try { await dial(target); }
    catch { setErrorText(dialByHandText(target)); }
  }
  return { call, errorText };
}
