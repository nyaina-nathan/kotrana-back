import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SetsRepository, type ExerciseForSet } from './sets.repository.js';
import type { CreateSetRequest, UpdateSetRequest } from './sets.schemas.js';
import type { WorkoutSet } from './workouts.types.js';

@Injectable()
export class SetsService {
  constructor(private readonly sets: SetsRepository) {}

  async create(
    userId: string,
    workoutId: string,
    input: CreateSetRequest,
  ): Promise<WorkoutSet> {
    const trackingType = await this.findUsableExercise(
      userId,
      input.exerciseId,
    );
    if (trackingType === 'reps' && input.reps === undefined) {
      throw new BadRequestException('This exercise tracks reps; provide reps');
    }
    if (trackingType === 'duration' && input.durationSeconds === undefined) {
      throw new BadRequestException(
        'This exercise tracks duration; provide durationSeconds',
      );
    }
    return this.sets.create(workoutId, userId, input);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateSetRequest,
  ): Promise<WorkoutSet> {
    const trackingType = await this.sets.findForUser(id, userId);
    if (!trackingType) {
      throw new NotFoundException('Set not found');
    }

    if (input.reps !== undefined && trackingType !== 'reps') {
      throw new BadRequestException(
        'This exercise tracks duration; reps cannot be set',
      );
    }
    if (input.durationSeconds !== undefined && trackingType !== 'duration') {
      throw new BadRequestException(
        'This exercise tracks reps; durationSeconds cannot be set',
      );
    }

    const updated = await this.sets.update(id, userId, input);
    if (!updated) {
      throw new NotFoundException('Set not found');
    }
    return updated;
  }

  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.sets.deleteForUser(id, userId))) {
      throw new NotFoundException('Set not found');
    }
  }

  private async findUsableExercise(
    userId: string,
    id: string,
  ): Promise<ExerciseForSet['trackingType']> {
    const exercise = await this.sets.findExercise(id);
    if (
      !exercise ||
      exercise.archivedAt ||
      (exercise.userId !== null && exercise.userId !== userId)
    ) {
      throw new NotFoundException('Exercise not found');
    }
    return exercise.trackingType;
  }
}
