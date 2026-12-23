import expoConfig from 'eslint-config-expo/flat.js';
import { defineConfig } from 'eslint/config';

const noLogging = 'The proxy never logs: a log line could carry health data, food text or a key (AI-1).';

// ESLint and its Expo configuration come from the repository root's node_modules.
export default defineConfig([
  expoConfig,
  { ignores: ['.wrangler/**', 'dist/**'] },
  {
    rules: {
      // `cloudflare:*` modules exist only in the Workers runtime; tsc checks every import.
      'import/no-unresolved': 'off',
      'no-console': 'error',
      'no-restricted-globals': ['error', { name: 'console', message: noLogging }],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'globalThis', property: 'console', message: noLogging }],
      'no-restricted-imports': ['error', {
        paths: [{ name: 'openai', message: 'Providers are called with plain fetch (AI-1).' }],
        patterns: [{ group: ['openai/*', '@anthropic-ai/*', '@ai-sdk/*', 'ai', '@sentry/*'], message: 'Providers are called with plain fetch, and nothing reports telemetry (AI-1).' }],
      }],
    },
  },
  // Tests spy on the console to prove it stays silent.
  { files: ['src/**/*.test.ts', 'test/**/*.ts'], rules: { 'no-console': 'off', 'no-restricted-globals': 'off' } },
  { files: ['scripts/**/*.mjs'], languageOptions: { globals: { process: 'readonly', fetch: 'readonly', URL: 'readonly', Buffer: 'readonly' } } },
]);
