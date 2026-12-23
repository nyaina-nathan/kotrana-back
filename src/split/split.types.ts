export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export type SplitDays = Record<Weekday, string>;

export interface Split {
  id: string;
  name: string;
  days: SplitDays;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
