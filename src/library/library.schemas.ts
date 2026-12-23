import { z } from 'zod';

const equipmentList = z.preprocess(
  (value) => {
    if (value === undefined) {
      return undefined;
    }
    const values = Array.isArray(value)
      ? value
      : typeof value === 'string'
        ? value.split(',')
        : value;
    if (!Array.isArray(values)) {
      return values;
    }
    return values
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  },
  z.array(z.string().min(1).max(100)).optional(),
);

export const listLibraryExercisesQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  muscle: z.string().trim().max(100).optional(),
  equipment: equipmentList,
  page: z.coerce.number().int().min(1).default(1),
});

export type ListLibraryExercisesQuery = z.infer<
  typeof listLibraryExercisesQuerySchema
>;
