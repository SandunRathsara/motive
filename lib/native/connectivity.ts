import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { useSyncExternalStore } from 'react';

/** Unknown reachability counts as online: a send that then fails is handled as a typed error. */
const online = (state: NetworkState) => state.isConnected !== false && state.isInternetReachable !== false;

export async function isOnline(): Promise<boolean> {
  try { return online(await getNetworkStateAsync()); } catch { return true; }
}
export function subscribeOnline(listener: (value: boolean) => void): () => void {
  const subscription = addNetworkStateListener((state) => listener(online(state)));
  return () => subscription.remove();
}

let current = true;
const subscribe = (notify: () => void) => {
  const update = (value: boolean) => { if (value !== current) { current = value; notify(); } };
  void isOnline().then(update);
  return subscribeOnline(update);
};
export const useOnline = (): boolean => useSyncExternalStore(subscribe, () => current);
