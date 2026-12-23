import type { TrackingType } from '../exercises/exercises.types.js';
import type { WeightUnit } from '../workouts/workouts.types.js';

export interface LastSet {
  position: number;
  reps: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
  weightUnit: WeightUnit;
}

export interface LastWorkout {
  workoutId: string;
  performedAt: Date;
  sets: LastSet[];
  total: number;
}

export interface LastResult {
  last: LastWorkout | null;
}

export interface ProgressPersonalBest {
  bestSet: number;
  bestTotal: number;
}

export interface ProgressHistoryEntry {
  workoutId: string;
  performedAt: Date;
  total: number;
  bestSet: number;
}

export interface Progress {
  exerciseId: string;
  unit: TrackingType;
  personalBest: ProgressPersonalBest;
  history: ProgressHistoryEntry[];
}
