import { parseRows, requireRecord, type SqlConnection } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { newProfileSchema, profileEditSchema, profileRowSchema, type NewProfile, type Profile, type ProfileEdit } from '../profile.schemas';
import { currentAge } from '../profile.utils';

export class ProfileError extends Error {
  constructor(readonly code: 'invalidInput' | 'invalidRecord' | 'recordWritesBlocked' | 'readFailed' | 'writeFailed') { super(code); this.name = 'ProfileError'; }
}

/** Accepts a transaction connection; never starts a nested transaction. */
export function createProfileRepository(connection?: SqlConnection, now: () => number = Date.now) {
  const db = () => connection ?? requireRecord();
  return {
    async read() {
      try {
        const { rows, skippedCount } = parseRows(profileRowSchema, await db().getAll('SELECT * FROM profile ORDER BY id'));
        const at = now();
        const profiles: Profile[] = rows.map((row) => ({ ...row, age: currentAge(row.recordedAge, row.ageRecordedAt, at) }));
        return { rows: profiles, skippedCount, profile: profiles[0] ?? null };
      } catch { throw new ProfileError('readFailed'); }
    },
    async insert(input: NewProfile): Promise<void> {
      if (!recordWritesAllowed()) throw new ProfileError('recordWritesBlocked');
      const parsed = newProfileSchema.safeParse(input);
      if (!parsed.success) throw new ProfileError('invalidInput');
      const profile = parsed.data;
      try {
        await db().run(`INSERT INTO profile (id, sex, age, age_recorded_at, height_cm, activity_level, weight_kg, weight_origin_json, created_at)
          VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`, [
          profile.sex, profile.age, profile.createdAt, profile.heightCm, profile.activityLevel, profile.weightKg,
          JSON.stringify(profile.weightOrigin), profile.createdAt,
        ]);
      } catch { throw new ProfileError('writeFailed'); }
    },
    /** Call inside a transaction that has checked the row (`editProfile`). Never touches the onboarding weight. */
    async update(input: ProfileEdit): Promise<void> {
      if (!recordWritesAllowed()) throw new ProfileError('recordWritesBlocked');
      const parsed = profileEditSchema.safeParse(input);
      if (!parsed.success) throw new ProfileError('invalidInput');
      const { sex, heightCm, activityLevel, age } = parsed.data;
      try {
        await db().run('UPDATE profile SET sex = ?, height_cm = ?, activity_level = ? WHERE id = 1', [sex, heightCm, activityLevel]);
        if (age !== undefined) await db().run('UPDATE profile SET age = ?, age_recorded_at = ? WHERE id = 1', [age, now()]);
      } catch { throw new ProfileError('writeFailed'); }
    },
  };
}
