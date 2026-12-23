import { useState } from 'react';
import { useForm, useStore } from '@tanstack/react-form';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { healthKeys } from '@/features/health';
import { activityLevelOptions, calculateCalorieFloor, nutritionKeys, withdrawKcalBelowFloorIn, type ActivityLevel, type Sex } from '@/features/nutrition';
import { planKeys, useCurrentPlan } from '@/features/plan';
import { useEditProfile, useProfile, type Profile } from '@/features/profile';
import { dayKey } from '@/lib/utils/time';
import { profileFormSchema } from '../onboarding.schemas';
import { readReferenceTrendWeight } from '../services/reference-weight';

/** `age` is null until the user types one, so an untouched age keeps following the derived age. */
type ProfileDraft = { sex: Sex; age: string | null; heightCm: string; activityLevel: ActivityLevel };
type TextField = 'age' | 'heightCm';

const ageWasChanged = (draft: ProfileDraft, profile: Profile) => draft.age !== null && Number(draft.age) !== profile.age;
/** An unchanged age is not re-validated: the derived age may have passed the input bound. */
const validate = (draft: ProfileDraft, profile: Profile) => profileFormSchema.safeParse({
  ...draft, age: ageWasChanged(draft, profile) ? draft.age : String(profile.recordedAge),
});

/** Settings > Profile (ONB-5). Saving changes the live floor, never the plan's targets. */
export function useProfileEditor() {
  const client = useQueryClient();
  const query = useProfile();
  const plan = useCurrentPlan();
  // Under the health root, so a sync that commits new weights refreshes it.
  const trend = useQuery({ queryKey: [...healthKeys.all, 'referenceWeight'], queryFn: () => readReferenceTrendWeight() });
  const edit = useEditProfile(withdrawKcalBelowFloorIn);
  const [touched, setTouched] = useState<Partial<Record<TextField, boolean>>>({});
  const profile = query.data?.profile ?? null;
  const defaultValues: ProfileDraft = {
    sex: profile?.sex ?? 'female', age: null, heightCm: profile ? String(profile.heightCm) : '', activityLevel: profile?.activityLevel ?? 1.3,
  };
  const form = useForm({ defaultValues, onSubmit: ({ value }) => {
    if (!profile) return;
    const parsed = validate(value, profile);
    if (!parsed.success) return;
    const { sex, heightCm, activityLevel, age } = parsed.data;
    // The floor behind the nutrition screens is derived from the Profile, and a proposal below it was withdrawn. A failure is shown from `edit.isError`.
    edit.mutateAsync({ sex, heightCm: Number(heightCm), activityLevel, ...(ageWasChanged(value, profile) ? { age: Number(age) } : {}) })
      .then(() => Promise.all([
        client.invalidateQueries({ queryKey: nutritionKeys.all }), client.invalidateQueries({ queryKey: planKeys.all }),
      ]), () => {});
  } });
  const values = useStore(form.store, (state) => state.values);
  const parsed = profile ? validate(values, profile) : null;
  const errorFor = (key: TextField) => touched[key] && parsed && !parsed.success ? parsed.error.issues.find((issue) => issue.path[0] === key)?.message : undefined;
  /** Every change drops the last result, so "Saved." never sits beside an unsaved draft. */
  const change = (apply: () => void) => { if (edit.isPending) return; edit.reset(); apply(); };

  const kcalTarget = plan.data?.status === 'present' ? plan.data.version?.snapshot.kcalTarget : undefined;
  let floorNotice: { text: string; canEditTarget: boolean } | null = null;
  if (edit.isSuccess && profile && !plan.isPending && !trend.isPending) {
    const floorKcal = calculateCalorieFloor(profile, trend.data ?? profile.weightKg).kcal;
    if (query.isError || kcalTarget === undefined) {
      floorNotice = { text: 'Motive couldn’t compare your kcal target with your floor just now. Your target hasn’t changed.', canEditTarget: false };
    } else if (kcalTarget < floorKcal) {
      floorNotice = {
        text: `Your floor is now ${Math.ceil(floorKcal).toLocaleString()} kcal, which is above your target of ${kcalTarget.toLocaleString()} kcal. Your target hasn’t changed. You can raise it when you’re ready.`,
        canEditTarget: true,
      };
    }
  }

  return {
    status: query.isPending ? 'loading' as const : profile ? 'ready' as const : 'error' as const,
    retry: () => { void query.refetch(); },
    busy: edit.isPending, saved: edit.isSuccess, floorNotice,
    errorText: edit.isError ? 'Couldn’t save your profile. Nothing was saved. Try again.' : undefined,
    sex: values.sex, activityLevel: values.activityLevel, activityOptions: activityLevelOptions,
    age: { value: values.age ?? (profile ? String(profile.age) : ''), error: errorFor('age'),
      hint: profile ? `Recorded as ${profile.recordedAge} on ${new Date(`${dayKey(profile.ageRecordedAt)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Motive adds a year on each anniversary of that date. Change it here if your birthday comes sooner.` : '' },
    height: { value: values.heightCm, error: errorFor('heightCm') },
    weightText: profile ? `Your onboarding weight of ${profile.weightKg} kg stays on record and isn’t edited here. Newer weights come from Apple Health.` : '',
    setText: (key: TextField, text: string) => change(() => form.setFieldValue(key, text)),
    blur: (key: TextField) => setTouched((previous) => ({ ...previous, [key]: true })),
    chooseSex: (sex: Sex) => change(() => form.setFieldValue('sex', sex)),
    chooseActivity: (level: ActivityLevel) => change(() => form.setFieldValue('activityLevel', level)),
    save: async () => {
      setTouched({ age: true, heightCm: true });
      if (parsed?.success && !edit.isPending) await form.handleSubmit();
    },
  };
}
export type ProfileEditorViewModel = ReturnType<typeof useProfileEditor>;
