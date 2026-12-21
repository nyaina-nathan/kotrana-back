import { z } from 'zod';

const exerciseName = z.string().trim().min(1);

const trackingType = z.enum(['reps', 'duration']);

export const listExercisesQuerySchema = z.object({
  search: z.string().trim().optional(),
});

export const createExerciseSchema = z.object({
  name: exerciseName,
  trackingType,
});

export const updateExerciseSchema = z.object({
  name: exerciseName,
});

export type ListExercisesQuery = z.infer<typeof listExercisesQuerySchema>;
export type CreateExerciseRequest = z.infer<typeof createExerciseSchema>;
export type UpdateExerciseRequest = z.infer<typeof updateExerciseSchema>;
