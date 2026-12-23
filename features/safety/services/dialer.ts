import { Linking } from 'react-native';
import { SafetyError } from '../safety.errors';
import { emergencyRegion } from '../safety.region';
import type { DialTarget } from '../safety.types';

/** Opens the iPhone call prompt; iOS asks before it places the call. The numbers are never logged. */
export async function dial(target: DialTarget): Promise<void> {
  const entry = target === 'emergency' ? emergencyRegion?.emergency : emergencyRegion?.crisis;
  if (!entry) throw new SafetyError('regionNotSet');
  try { await Linking.openURL(`tel:${entry.number.replace(/[^\d+]/g, '')}`); }
  catch { throw new SafetyError('dialFailed'); }
}
