import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SafetyError } from '../safety.errors';
import type { DataCardsViewModel, OpenDataCard } from '../safety.types';
import { safetyService } from '../services/safety-service';
import { safetyKeys } from './query-keys';

/** Open data cards for Today (SAFE-6). A card leaves the screen only after its dismissal is saved. */
export function useDataCards(): DataCardsViewModel {
  const client = useQueryClient();
  const query = useQuery<OpenDataCard[], SafetyError>({ queryKey: safetyKeys.dataCards, queryFn: () => safetyService.openDataCards() });
  const mutation = useMutation<void, SafetyError, string>({
    mutationKey: safetyKeys.dismiss,
    mutationFn: (episodeId) => safetyService.dismissDataCard(episodeId),
    onSettled: () => client.invalidateQueries({ queryKey: safetyKeys.dataCards }),
  });
  const cards = query.data ?? [];
  // The card may have cleared by itself since (SAFE-6); its message goes with it.
  const notDismissed = mutation.isError && cards.some((card) => card.episodeId === mutation.variables);
  return {
    cards,
    busy: mutation.isPending,
    errorText: notDismissed ? "Couldn't dismiss this card. Try again."
      : query.isError ? "Couldn't check for safety cards. Reopen Motive to try again." : null,
    dismiss: (episodeId) => mutation.mutate(episodeId),
  };
}
