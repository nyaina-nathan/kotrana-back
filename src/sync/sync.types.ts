import type { TrackingType } from '../exercises/exercises.types.js';
import type { SplitDays } from '../split/split.types.js';
import type { WeightUnit } from '../workouts/workouts.types.js';

export const SYNC_ENTITIES = [
  'exercise',
  'split',
  'workout',
  'set',
  'bodyWeight',
] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

export type SyncOp = 'upsert' | 'delete';

export interface SyncChangeInput {
  entity: SyncEntity;
  id: string;
  op: SyncOp;
  data?: unknown;
}

export interface SyncRequest {
  cursor: number;
  changes: SyncChangeInput[];
}

export interface SyncRejection {
  entity: SyncEntity;
  id: string;
  code: string;
  message: string;
}

export interface SyncAccepted {
  entity: SyncEntity;
  id: string;
}

export interface ExercisePullData {
  name: string;
  trackingType: TrackingType;
  isCustom: boolean;
  archivedAt: string | null;
}

export interface SplitPullData {
  name: string;
  days: SplitDays;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkoutPullData {
  performedAt: string;
  finishedAt: string | null;
  durationMinutes: number;
  notes: string | null;
  updatedAt: string;
}

export interface SetPullData {
  workoutId: string;
  exerciseId: string;
  position: number;
  reps: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
  weightUnit: WeightUnit;
}

export interface BodyWeightPullData {
  weightKg: number;
  measuredOn: string;
  createdAt: string;
}

export type SyncPullData =
  | ExercisePullData
  | SplitPullData
  | WorkoutPullData
  | SetPullData
  | BodyWeightPullData;

export interface SyncPullChange {
  seq: number;
  entity: SyncEntity;
  id: string;
  op: SyncOp;
  data: SyncPullData | null;
}

export interface SyncBuiltinExercise {
  id: string;
  name: string;
  trackingType: TrackingType;
}

export interface SyncResponse {
  cursor: number;
  changes: SyncPullChange[];
  rejected: SyncRejection[];
  /** Every submitted change that was applied (or was a harmless no-op). */
  accepted: SyncAccepted[];
  hasMore: boolean;
  /**
   * Built-in exercises are seeded outside the change log. They are included
   * when a client starts from cursor 0 so a fresh device receives the library.
   */
  builtinExercises?: SyncBuiltinExercise[];
}
