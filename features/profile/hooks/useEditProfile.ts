import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProfileEdit } from '../profile.schemas';
import { editProfile } from '../services/edit-profile';
import type { ProfileError } from '../services/profile-repository';
import { profileKeys } from './query-keys';

/** Success is reported only after the commit and the Profile refetch. The plan is never written, so its queries stay. */
export function useEditProfile() {
  const client = useQueryClient();
  return useMutation<void, ProfileError, ProfileEdit>({
    mutationKey: profileKeys.edit, mutationFn: (edit) => editProfile(edit),
    onSuccess: () => client.invalidateQueries({ queryKey: profileKeys.all }),
  });
}
