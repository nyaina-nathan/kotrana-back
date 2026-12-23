import { z } from 'zod';

const positiveInt = z.number().int().min(1);
const weightKg = z.number().min(0).max(999.99);
export const weightUnitSchema = z.enum(['kg', 'lbs']);
export type WeightUnit = z.infer<typeof weightUnitSchema>;

export const createSetSchema = z
  .object({
    exerciseId: z.uuid(),
    reps: positiveInt.optional(),
    durationSeconds: positiveInt.optional(),
    weightKg: weightKg.optional(),
    weightUnit: weightUnitSchema.optional(),
  })
  .refine(
    (value) =>
      (value.reps === undefined) !== (value.durationSeconds === undefined),
    { message: 'Provide exactly one of reps or durationSeconds' },
  );

export const updateSetSchema = z
  .object({
    reps: positiveInt.optional(),
    durationSeconds: positiveInt.optional(),
    weightKg: weightKg.nullable().optional(),
    weightUnit: weightUnitSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Nothing to update',
  })
  .refine(
    (value) => value.reps === undefined || value.durationSeconds === undefined,
    { message: 'Provide only one of reps or durationSeconds' },
  );

export type CreateSetRequest = z.infer<typeof createSetSchema>;
export type UpdateSetRequest = z.infer<typeof updateSetSchema>;
