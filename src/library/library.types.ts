export interface LibraryExerciseSummary {
  id: string;
  name: string;
  imageUrl: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  equipment: string | null;
  level: string | null;
  category: string | null;
}

export interface LibraryExerciseDetail extends LibraryExerciseSummary {
  force: string | null;
  mechanic: string | null;
  instructions: string[];
}

export interface PaginatedLibraryExercises {
  data: LibraryExerciseSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
