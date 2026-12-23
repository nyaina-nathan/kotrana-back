import { z } from 'zod';

const trackingType = z.enum(['reps', 'duration']);

export const listExercisesQuerySchema = z.object({
  search: z.string().trim().optional(),
});

export const createExerciseSchema = z.object({
  libraryExerciseId: z.string().trim().min(1).max(100),
});

export const updateExerciseSchema = z.object({
  trackingType,
});

export type ListExercisesQuery = z.infer<typeof listExercisesQuerySchema>;
export type CreateExerciseRequest = z.infer<typeof createExerciseSchema>;
export type UpdateExerciseRequest = z.infer<typeof updateExerciseSchema>;
