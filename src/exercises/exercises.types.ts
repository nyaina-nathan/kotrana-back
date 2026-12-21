export type TrackingType = 'reps' | 'duration';

export interface Exercise {
  id: string;
  name: string;
  trackingType: TrackingType;
  isCustom: boolean;
}
