import type { VerificationScenario } from '@/lib/contracts/verification-scenario';

export interface VerificationScenariosViewModel {
  scenarios: readonly Pick<VerificationScenario, 'id' | 'title' | 'group'>[];
  load: (id: string) => void;
  busy: boolean;
  loadedId: string | null;
  errorText?: string;
}
