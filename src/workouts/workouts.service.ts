import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateWorkoutRequest,
  FinishWorkoutRequest,
  ListWorkoutsQuery,
  UpdateWorkoutRequest,
} from './workouts.schemas.js';
import { WorkoutsRepository } from './workouts.repository.js';
import type {
  FinishResult,
  PaginatedWorkouts,
  Workout,
  WorkoutDetail,
} from './workouts.types.js';

@Injectable()
export class WorkoutsService {
  constructor(private readonly workouts: WorkoutsRepository) {}

  create(
    userId: string,
    input: CreateWorkoutRequest | undefined,
  ): Promise<Workout> {
    return this.workouts.create(userId, {
      ...(input?.performedAt
        ? { performedAt: new Date(input.performedAt) }
        : {}),
      ...(input?.notes !== undefined ? { notes: input.notes } : {}),
    });
  }

  list(userId: string, query: ListWorkoutsQuery): Promise<PaginatedWorkouts> {
    return this.workouts.list(userId, {
      ...(query.from ? { from: new Date(query.from) } : {}),
      ...(query.to ? { to: new Date(query.to) } : {}),
      page: query.page,
      limit: query.limit,
    });
  }

  async get(userId: string, id: string): Promise<WorkoutDetail> {
    const workout = await this.workouts.findDetail(id, userId);
    if (!workout) {
      throw new NotFoundException('Workout not found');
    }
    return workout;
  }

  async update(
    userId: string,
    id: string,
    input: UpdateWorkoutRequest,
  ): Promise<Workout> {
    const workout = await this.workouts.update(id, userId, {
      ...(input.performedAt
        ? { performedAt: new Date(input.performedAt) }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    });
    if (!workout) {
      throw new NotFoundException('Workout not found');
    }
    return workout;
  }

  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.workouts.delete(id, userId))) {
      throw new NotFoundException('Workout not found');
    }
  }

  async finish(
    userId: string,
    id: string,
    input: FinishWorkoutRequest | undefined,
  ): Promise<FinishResult> {
    const workout = await this.workouts.findDetail(id, userId);
    if (!workout) {
      throw new NotFoundException('Workout not found');
    }

    const finishedAt = input?.finishedAt
      ? new Date(input.finishedAt)
      : undefined;
    if (finishedAt && finishedAt.getTime() < workout.performedAt.getTime()) {
      throw new BadRequestException(
        'finishedAt must not be before performedAt',
      );
    }

    const result = await this.workouts.finish(
      id,
      userId,
      finishedAt,
      input?.durationMinutes,
    );
    if (!result) {
      throw new NotFoundException('Workout not found');
    }
    return result;
  }
}
