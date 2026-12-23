import { useMutation } from '@tanstack/react-query';
import { verificationLoader } from '../verification.gate';
import type { VerificationScenariosViewModel } from '../verification.types';

const mutationKey = ['verification', 'load'] as const;

function errorText(error: unknown): string | undefined {
  if (!error) return undefined;
  if (verificationLoader && error instanceof verificationLoader.VerificationLoadError && error.code === 'recordNotFresh') {
    return 'Not loaded. Scenarios need a newly set up record: delete all data, set up again, then load one.';
  }
  return 'Not loaded. Nothing was changed.';
}

/** Null in the owner variant, where the loader isn't in the bundle. */
export function useVerificationScenarios(): VerificationScenariosViewModel | null {
  const { mutate, isPending, isSuccess, variables, error } = useMutation({
    mutationKey,
    mutationFn: async (id: string) => { await verificationLoader?.loadVerificationScenario(id); },
  });
  if (!verificationLoader) return null;
  return {
    scenarios: verificationLoader.verificationScenarios.map(({ id, title, group }) => ({ id, title, group })),
    load: mutate, busy: isPending, loadedId: isSuccess ? variables ?? null : null, errorText: errorText(error),
  };
}
