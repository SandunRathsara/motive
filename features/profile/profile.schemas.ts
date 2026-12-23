import { z } from 'zod';
import { storedJsonSchema } from '@/lib/contracts/stored-json';
import { activityLevelOptions, nutritionInputBounds } from '@/lib/contracts/nutrition-inputs';

export const weightOriginSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('typed') }).strict(),
  z.object({ kind: z.literal('health'), sampleTime: z.number().int(), sourceName: z.string().min(1) }).strict(),
]);
export const profileInputSchema = z.object({
  sex: z.enum(['female', 'male']), age: z.number().int().min(nutritionInputBounds.age.min).max(nutritionInputBounds.age.max),
  heightCm: z.number().min(nutritionInputBounds.heightCm.min).max(nutritionInputBounds.heightCm.max),
  activityLevel: z.literal(activityLevelOptions.map((option) => option.value)),
  weightKg: z.number().min(nutritionInputBounds.weightKg.min).max(nutritionInputBounds.weightKg.max), weightOrigin: weightOriginSchema,
}).strict();
/** What onboarding inserts; the age is recorded at `createdAt`. */
export const newProfileSchema = profileInputSchema.extend({ createdAt: z.number().int() });
/** Settings > Profile (ONB-5). `age` is left out unless the user changed it, so its recorded date is kept. */
export const profileEditSchema = profileInputSchema.pick({ sex: true, heightCm: true, activityLevel: true })
  .extend({ age: profileInputSchema.shape.age.optional() }).strict();
/** The stored row: `recordedAge` is bounded like the input; the derived current age may exceed that bound. */
export const storedProfileSchema = profileInputSchema.omit({ age: true })
  .extend({ recordedAge: profileInputSchema.shape.age, ageRecordedAt: z.number().int(), createdAt: z.number().int() }).strict();
export type ProfileInput = z.infer<typeof profileInputSchema>;
export type NewProfile = z.infer<typeof newProfileSchema>;
export type ProfileEdit = z.infer<typeof profileEditSchema>;
export type StoredProfile = z.infer<typeof storedProfileSchema>;
/** `age` is the current age, derived on read. Rules use `age`, never `recordedAge`. */
export type Profile = StoredProfile & { age: number };
export type WeightOrigin = z.infer<typeof weightOriginSchema>;
export const profileRowSchema = z.object({
  id: z.literal(1), sex: z.string(), age: z.number(), age_recorded_at: z.number().int(), height_cm: z.number(), activity_level: z.number(),
  weight_kg: z.number(), weight_origin_json: storedJsonSchema, created_at: z.number().int(),
}).strict().transform((row) => ({
  sex: row.sex, recordedAge: row.age, ageRecordedAt: row.age_recorded_at, heightCm: row.height_cm, activityLevel: row.activity_level,
  weightKg: row.weight_kg, weightOrigin: row.weight_origin_json, createdAt: row.created_at,
})).pipe(storedProfileSchema);
