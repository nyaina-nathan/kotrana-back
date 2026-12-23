import { z } from 'zod';

const dateTime = z.iso.datetime({ offset: true });

export const createWorkoutSchema = z.object({
  performedAt: dateTime.optional(),
  notes: z.string().optional(),
});

export const updateWorkoutSchema = z.object({
  performedAt: dateTime.optional(),
  notes: z.string().optional(),
});

export const listWorkoutsQuerySchema = z.object({
  from: dateTime.optional(),
  to: dateTime.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).default(20),
});

export const finishWorkoutSchema = z.object({
  finishedAt: dateTime.optional(),
  durationMinutes: z.number().int().min(0).optional(),
});

export type CreateWorkoutRequest = z.infer<typeof createWorkoutSchema>;
export type UpdateWorkoutRequest = z.infer<typeof updateWorkoutSchema>;
export type ListWorkoutsQuery = z.infer<typeof listWorkoutsQuerySchema>;
export type FinishWorkoutRequest = z.infer<typeof finishWorkoutSchema>;
