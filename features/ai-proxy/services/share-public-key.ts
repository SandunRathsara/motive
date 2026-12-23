import { Share } from 'react-native';

/** Text through React Native's own sheet; `expo-sharing` shares files only. The public key is not a secret. */
export async function sharePublicKey(publicKey: string): Promise<boolean> {
  try { await Share.share({ message: publicKey }); return true; } catch { return false; }
}
