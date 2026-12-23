import { requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import type { ProfileEdit } from '../profile.schemas';
import { createProfileRepository, ProfileError } from './profile-repository';

export interface EditProfileOptions {
  connection?: SqlExecutor;
  now?: () => number;
  /** What another feature must commit together with the edit; a throw rolls both back. Use only `tx`. */
  alsoIn?: (tx: SqlConnection, now: number) => Promise<void>;
}

/** ONB-5: writes only the Profile row. Targets are untouched and no Plan Version is created. */
export async function editProfile(edit: ProfileEdit, options: EditProfileOptions = {}): Promise<void> {
  const now = options.now ?? Date.now;
  try {
    await (options.connection ?? requireRecord()).transaction(async (tx) => {
      const profiles = createProfileRepository(tx, now);
      const stored = await profiles.read();
      if (!stored.profile || stored.skippedCount) throw new ProfileError('invalidRecord');
      await profiles.update(edit);
      await options.alsoIn?.(tx, now());
      if (!recordWritesAllowed()) throw new ProfileError('recordWritesBlocked');
    });
  } catch (error) {
    throw error instanceof ProfileError ? error : new ProfileError('writeFailed');
  }
}
