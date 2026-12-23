import type { Prisma } from '../prisma/generated/client.js';
import type { Workout, WorkoutSet } from './workouts.types.js';

export const workoutSelect = {
  id: true,
  performed_at: true,
  finished_at: true,
  duration_minutes: true,
  notes: true,
} satisfies Prisma.workoutsSelect;

export type WorkoutRow = Prisma.workoutsGetPayload<{
  select: typeof workoutSelect;
}>;

export const setSelect = {
  id: true,
  exercise_id: true,
  position: true,
  reps: true,
  duration_seconds: true,
  weight_kg: true,
  weight_unit: true,
} satisfies Prisma.setsSelect;

export type SetRow = Prisma.setsGetPayload<{ select: typeof setSelect }>;

export function toWorkout(row: WorkoutRow): Workout {
  return {
    id: row.id,
    performedAt: row.performed_at,
    finishedAt: row.finished_at,
    durationMinutes: row.duration_minutes,
    notes: row.notes,
  };
}

export function toWorkoutSet(row: SetRow): WorkoutSet {
  return {
    id: row.id,
    exerciseId: row.exercise_id,
    position: row.position,
    reps: row.reps,
    durationSeconds: row.duration_seconds,
    weightKg: row.weight_kg === null ? null : row.weight_kg.toNumber(),
    weightUnit: row.weight_unit === 'lbs' ? 'lbs' : 'kg',
  };
}
