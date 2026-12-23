import type { ProxyErrorCode } from '@/lib/contracts/ai-proxy';
import { proxyLimits } from '@/lib/contracts/ai-proxy';
import type { ProxyKeyErrorCode } from '@/lib/native/proxy-key';

export type ProxyConnectionStatus = 'enrolled' | 'notEnrolled' | 'clockOff' | 'disabled' | 'capReached' | 'unreachable';
export interface ProxyConnectionResult { status: ProxyConnectionStatus; label: string; detail: string }
export type ProxyKeyView =
  | { state: 'loading' }
  | { state: 'ready'; fingerprint: string; software: boolean }
  | { state: 'failed'; text: string };
export type ProxyConnectionView = { state: 'idle' } | { state: 'checking' } | ({ state: 'done' } & ProxyConnectionResult);

const labels: Record<ProxyConnectionStatus, string> = {
  enrolled: 'Enrolled', notEnrolled: 'Not enrolled', clockOff: 'Clock off', disabled: 'Disabled', capReached: 'Cap reached', unreachable: 'Unreachable',
};
const result = (status: ProxyConnectionStatus, detail: string): ProxyConnectionResult => ({ status, label: labels[status], detail });

/** The transport already corrects a wrong clock, so a working connection stays Enrolled and only mentions it. */
export function enrolledResult(clockOffMs: number): ProxyConnectionResult {
  const minutes = Math.round(Math.abs(clockOffMs) / 60_000);
  return result('enrolled', Math.abs(clockOffMs) <= proxyLimits.clockSkewMs ? 'The proxy accepts this iPhone’s key.'
    : `The proxy accepts this iPhone’s key. This iPhone’s clock is about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} off, and Motive corrects for it.`);
}
export function failedResult(code: ProxyErrorCode): ProxyConnectionResult {
  switch (code) {
    case 'unauthorized': return result('notEnrolled', 'The proxy doesn’t know this key. Share the public key and pin it in the Worker, then check again.');
    case 'clockSkew': return result('clockOff', 'This iPhone’s clock is too far from the proxy’s. Turn on Set Automatically in Date & Time, then check again.');
    case 'disabled': return result('disabled', 'The proxy is switched off. Nothing can be sent until you turn it on again.');
    case 'capReached': return result('capReached', 'The spending limit is reached, so AI requests are refused.');
    case 'offline': return result('unreachable', 'This iPhone is offline.');
    case 'notConfigured': return result('unreachable', 'This build has no proxy address, so nothing was sent.');
    case 'timeout': return result('unreachable', 'The proxy didn’t answer in time.');
    default: return result('unreachable', 'The proxy didn’t answer as expected.');
  }
}

export const keyFailureText = (code: ProxyKeyErrorCode): string => code === 'unavailable'
  ? 'This device can’t create a Secure Enclave key, so it can’t use the AI proxy. Everything else in Motive works.'
  : 'Couldn’t read this iPhone’s key. Nothing was changed. Try again.';

/** Groups of four are easier to compare by eye than 64 characters in a row. */
export const formatFingerprint = (hex: string): string => hex.match(/.{1,4}/g)?.join(' ') ?? hex;
