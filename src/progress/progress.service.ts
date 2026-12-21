import { Injectable, NotFoundException } from '@nestjs/common';
import {
  ExercisesRepository,
  type ExerciseRecord,
} from '../exercises/exercises.repository.js';
import { ProgressRepository } from './progress.repository.js';
import type {
  ExerciseProgressQuery,
  LastPerformanceQuery,
} from './progress.schemas.js';
import type { LastResult, Progress } from './progress.types.js';

@Injectable()
export class ProgressService {
  constructor(
    private readonly exercises: ExercisesRepository,
    private readonly progress: ProgressRepository,
  ) {}

  async getLast(
    userId: string,
    exerciseId: string,
    query: LastPerformanceQuery,
  ): Promise<LastResult> {
    const exercise = await this.requireExercise(userId, exerciseId);
    const last = await this.progress.findLastPerformance(
      userId,
      exercise.id,
      query.excludeWorkoutId,
    );
    return { last };
  }

  async getProgress(
    userId: string,
    exerciseId: string,
    query: ExerciseProgressQuery,
  ): Promise<Progress> {
    const exercise = await this.requireExercise(userId, exerciseId);
    return this.progress.findProgress(
      userId,
      exercise.id,
      exercise.trackingType,
      {
        ...(query.from ? { from: new Date(query.from) } : {}),
        ...(query.to ? { to: new Date(query.to) } : {}),
      },
    );
  }

  private async requireExercise(
    userId: string,
    id: string,
  ): Promise<ExerciseRecord> {
    const exercise = await this.exercises.findById(id);
    if (!exercise || (exercise.userId !== null && exercise.userId !== userId)) {
      throw new NotFoundException('Exercise not found');
    }
    return exercise;
  }
}
