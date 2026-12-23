import { useMutation } from '@tanstack/react-query';
import type { WeightSeedViewModel } from '../safety.types';
import { verificationTools } from '../services/load-verification-tools';

/** §10b seeded weight scenario: seed raises the Today card, clear removes the weigh-ins again. Null in owner builds. */
export function useWeightSeed(): WeightSeedViewModel | null {
  const mutation = useMutation<void, Error, 'seed' | 'clear'>({
    mutationFn: async (step) => { await (step === 'seed' ? verificationTools?.seedWeightChange(Date.now()) : verificationTools?.clearWeightSeed()); },
  });
  if (!verificationTools) return null;
  return {
    busy: mutation.isPending,
    statusText: !mutation.isSuccess ? null : mutation.variables === 'seed' ? 'Weigh-ins seeded. Check Today.' : 'Seeded weigh-ins cleared. Check Today.',
    errorText: mutation.isError ? "Couldn't change the seeded weigh-ins. Try again." : null,
    seed: () => mutation.mutate('seed'),
    clear: () => mutation.mutate('clear'),
  };
}
