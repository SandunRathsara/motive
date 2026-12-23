import { useState } from 'react';
import type { SafetyFixtureReport } from '../safety.types';
import { verificationTools } from '../services/load-verification-tools';

/** §10b: the production matcher over the bundled fixtures, plus the region check. Null in owner builds. */
export function useSafetyFixtureReport(): SafetyFixtureReport | null {
  const [report] = useState(() => verificationTools?.runSafetyFixtures() ?? null);
  return report;
}
