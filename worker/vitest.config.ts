import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc', environment: 'dev' },
      // Explicit synthetic secrets, so a local .dev.vars never reaches a test.
      miniflare: {
        bindings: {
          OPENAI_API_KEY: 'synthetic-openai-key',
          ANTHROPIC_API_KEY: 'synthetic-anthropic-key',
          FDC_API_KEY: 'synthetic-fdc-key',
          ADMIN_KEY: 'synthetic-admin-key-0123456789abcdef',
          ENROLLED_PUBLIC_KEYS: '',
        },
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts'] },
});
