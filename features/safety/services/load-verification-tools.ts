/**
 * Metro inlines the variant and drops the untaken branch, so owner builds never contain the fixtures or tools. The
 * check must stay written out here: an imported constant isn't folded.
 */
export const verificationTools: typeof import('./verification-tools') | null =
  process.env.EXPO_PUBLIC_APP_VARIANT === 'verification' ? require('./verification-tools') : null;
