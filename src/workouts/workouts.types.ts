import type { TrackingType } from '../exercises/exercises.types.js';

export interface Workout {
  id: string;
  performedAt: Date;
  finishedAt: Date | null;
  durationMinutes: number;
  notes: string | null;
}

export type WeightUnit = 'kg' | 'lbs';

export interface WorkoutSet {
  id: string;
  exerciseId: string;
  position: number;
  reps: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
  weightUnit: WeightUnit;
}

export interface WorkoutListItem extends Workout {
  exerciseCount: number;
  setCount: number;
}

export interface PaginatedWorkouts {
  data: WorkoutListItem[];
  page: number;
  limit: number;
  total: number;
}

export interface WorkoutDetail extends Workout {
  sets: WorkoutSet[];
}

export interface FinishExercise {
  exerciseId: string;
  name: string;
  unit: TrackingType;
  previousTotal: number | null;
  total: number;
  difference: number | null;
}

export interface FinishResult {
  id: string;
  finishedAt: Date;
  durationMinutes: number;
  exercises: FinishExercise[];
}
