import { z } from 'zod';
import { isValidDateOnly } from '../body-weights/body-weights.dates.js';
import { splitDaysSchema } from '../split/split.schemas.js';
import { SYNC_ENTITIES } from './sync.types.js';

const dateTime = z.iso.datetime({ offset: true });

export const syncChangeSchema = z.object({
  entity: z.enum(SYNC_ENTITIES),
  id: z.string().min(1),
  op: z.enum(['upsert', 'delete']),
  data: z.unknown().optional(),
});

export const syncRequestSchema = z.object({
  cursor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  changes: z.array(syncChangeSchema).max(1000).default([]),
});

export const syncExerciseDataSchema = z.object({
  name: z.string().trim().min(1),
  trackingType: z.enum(['reps', 'duration']).optional(),
});

export const syncSplitDataSchema = z.object({
  name: z.string().trim().min(1).max(60),
  days: splitDaysSchema,
  isActive: z.boolean().default(false),
  createdAt: dateTime.optional(),
});

export const syncWorkoutDataSchema = z.object({
  performedAt: dateTime,
  finishedAt: dateTime.nullable().optional(),
  durationMinutes: z.number().int().min(0).optional(),
  notes: z.string().nullable().optional(),
});

export const syncSetDataSchema = z.object({
  workoutId: z.uuid(),
  exerciseId: z.uuid(),
  position: z.number().int().min(1),
  reps: z.number().int().min(1).nullable().optional(),
  durationSeconds: z.number().int().min(1).nullable().optional(),
  weightKg: z.number().min(0).max(999.99).nullable().optional(),
  weightUnit: z.enum(['kg', 'lbs']).optional(),
});

export const syncBodyWeightDataSchema = z.object({
  weightKg: z.number().gt(0).max(999.999),
  measuredOn: z.iso
    .date()
    .refine(isValidDateOnly, { message: 'Invalid calendar date' }),
  createdAt: dateTime.optional(),
});

export type SyncExerciseData = z.infer<typeof syncExerciseDataSchema>;
export type SyncSplitData = z.infer<typeof syncSplitDataSchema>;
export type SyncWorkoutData = z.infer<typeof syncWorkoutDataSchema>;
export type SyncSetData = z.infer<typeof syncSetDataSchema>;
export type SyncBodyWeightData = z.infer<typeof syncBodyWeightDataSchema>;
