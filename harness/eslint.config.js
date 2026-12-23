const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

// ESLint and its Expo configuration come from the repository root's node_modules.
module.exports = defineConfig([
  expoConfig,
  { languageOptions: { globals: globals.node } },
  { rules: { 'no-console': 'error' } },
  // The command line is the harness's only output surface.
  { files: ['src/cli.ts'], rules: { 'no-console': 'off' } },
]);
