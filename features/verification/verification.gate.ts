/**
 * BUILD-1: the only way into fixture code. The variable is tested here, spelled out: the bundler folds the
 * comparison and drops the `require` from owner bundles, which it can't do for a constant imported from
 * `lib/build`. The architecture check enforces this shape.
 */
export const verificationLoader = process.env.EXPO_PUBLIC_APP_VARIANT === 'verification'
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would always be bundled
  ? (require('./services/verification-loader') as typeof import('./services/verification-loader'))
  : null;
