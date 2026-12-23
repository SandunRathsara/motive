import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProfileEdit } from '../profile.schemas';
import { editProfile, type EditProfileOptions } from '../services/edit-profile';
import type { ProfileError } from '../services/profile-repository';
import { profileKeys } from './query-keys';

/** Success is reported only after the commit and the Profile refetch. The caller refreshes whatever `alsoIn` writes. */
export function useEditProfile(alsoIn?: EditProfileOptions['alsoIn']) {
  const client = useQueryClient();
  return useMutation<void, ProfileError, ProfileEdit>({
    mutationKey: profileKeys.edit, mutationFn: (edit) => editProfile(edit, { alsoIn }),
    onSuccess: () => client.invalidateQueries({ queryKey: profileKeys.all }),
  });
}
