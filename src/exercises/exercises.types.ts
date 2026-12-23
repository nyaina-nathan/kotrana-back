export type TrackingType = 'reps' | 'duration';

export interface Exercise {
  id: string;
  libraryExerciseId: string;
  name: string;
  trackingType: TrackingType;
  imageUrl: string | null;
  primaryMuscles: string[];
  equipment: string | null;
  level: string | null;
}
