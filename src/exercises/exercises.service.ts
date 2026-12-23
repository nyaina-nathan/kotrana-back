import { Injectable, NotFoundException } from '@nestjs/common';
import { ExercisesRepository } from './exercises.repository.js';
import type {
  CreateExerciseRequest,
  ListExercisesQuery,
  UpdateExerciseRequest,
} from './exercises.schemas.js';
import type { Exercise } from './exercises.types.js';

@Injectable()
export class ExercisesService {
  constructor(private readonly exercises: ExercisesRepository) {}

  async list(
    userId: string,
    query: ListExercisesQuery,
  ): Promise<{ data: Exercise[] }> {
    const data = await this.exercises.listVisible(
      userId,
      query.search || undefined,
    );
    return { data };
  }

  add(userId: string, input: CreateExerciseRequest): Promise<Exercise> {
    return this.exercises.addFromLibrary(userId, input.libraryExerciseId);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateExerciseRequest,
  ): Promise<Exercise> {
    const exercise = await this.exercises.updateTrackingType(
      id,
      userId,
      input.trackingType,
    );
    if (!exercise) {
      throw new NotFoundException('Exercise not found');
    }
    return exercise;
  }

  async archive(userId: string, id: string): Promise<void> {
    if (!(await this.exercises.archive(id, userId))) {
      throw new NotFoundException('Exercise not found');
    }
  }
}
