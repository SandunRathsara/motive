import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import type { ProfileEdit } from '../profile.schemas';
import { createProfileRepository, ProfileError } from './profile-repository';

/** ONB-5: writes only the Profile row. Targets are untouched and no Plan Version is created. */
export async function editProfile(edit: ProfileEdit, options: { connection?: SqlExecutor; now?: () => number } = {}): Promise<void> {
  try {
    await (options.connection ?? requireRecord()).transaction(async (tx) => {
      const profiles = createProfileRepository(tx, options.now);
      const stored = await profiles.read();
      if (!stored.profile || stored.skippedCount) throw new ProfileError('invalidRecord');
      await profiles.update(edit);
      if (!recordWritesAllowed()) throw new ProfileError('recordWritesBlocked');
    });
  } catch (error) {
    throw error instanceof ProfileError ? error : new ProfileError('writeFailed');
  }
}
