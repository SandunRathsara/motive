module.exports = {
  preset: 'jest-expo',
  // The Worker and harness have their own runners.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/worker/', '<rootDir>/harness/'],
  modulePathIgnorePatterns: ['<rootDir>/worker/', '<rootDir>/harness/'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
};
