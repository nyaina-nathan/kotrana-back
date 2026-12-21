import { z } from 'zod';

const dateTime = z.iso.datetime({ offset: true });

export const lastPerformanceQuerySchema = z.object({
  excludeWorkoutId: z.uuid().optional(),
});

export const exerciseProgressQuerySchema = z.object({
  from: dateTime.optional(),
  to: dateTime.optional(),
});

export type LastPerformanceQuery = z.infer<typeof lastPerformanceQuerySchema>;
export type ExerciseProgressQuery = z.infer<typeof exerciseProgressQuerySchema>;
