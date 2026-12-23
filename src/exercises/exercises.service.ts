import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ExercisesRepository,
  type ExerciseRecord,
} from './exercises.repository.js';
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

  create(userId: string, input: CreateExerciseRequest): Promise<Exercise> {
    return this.exercises.create(userId, input);
  }

  async rename(
    userId: string,
    id: string,
    input: UpdateExerciseRequest,
  ): Promise<Exercise> {
    const exercise = await this.findOwned(userId, id);
    if (exercise.userId === null) {
      throw new BadRequestException('Built-in exercises cannot be renamed');
    }
    return this.exercises.rename(id, userId, input.name);
  }

  async archive(userId: string, id: string): Promise<void> {
    const exercise = await this.findOwned(userId, id);
    if (exercise.userId === null) {
      throw new BadRequestException('Built-in exercises cannot be archived');
    }
    await this.exercises.archive(id, userId);
  }

  private async findOwned(userId: string, id: string): Promise<ExerciseRecord> {
    const exercise = await this.exercises.findById(id);
    if (
      !exercise ||
      exercise.archivedAt ||
      (exercise.userId !== null && exercise.userId !== userId)
    ) {
      throw new NotFoundException('Exercise not found');
    }
    return exercise;
  }
}
