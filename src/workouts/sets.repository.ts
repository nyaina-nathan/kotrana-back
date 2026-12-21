import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TrackingType } from '../exercises/exercises.types.js';
import { setSelect, toWorkoutSet } from './workouts.mappers.js';
import type { CreateSetRequest, UpdateSetRequest } from './sets.schemas.js';
import type { WorkoutSet } from './workouts.types.js';

export interface ExerciseForSet {
  id: string;
  userId: string | null;
  trackingType: TrackingType;
  archivedAt: Date | null;
}

@Injectable()
export class SetsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findExercise(id: string): Promise<ExerciseForSet | null> {
    const row = await this.prisma.exercises.findUnique({
      where: { id },
      select: {
        id: true,
        user_id: true,
        tracking_type: true,
        archived_at: true,
      },
    });
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          trackingType: row.tracking_type,
          archivedAt: row.archived_at,
        }
      : null;
  }

  async create(
    workoutId: string,
    userId: string,
    input: CreateSetRequest,
  ): Promise<WorkoutSet> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the workout row so concurrent inserts cannot take the same
      // position; the owner filter also hides other users' workouts.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM workouts
        WHERE id = ${workoutId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new NotFoundException('Workout not found');
      }

      const max = await tx.sets.aggregate({
        where: { workout_id: workoutId },
        _max: { position: true },
      });

      const row = await tx.sets.create({
        data: {
          workout_id: workoutId,
          exercise_id: input.exerciseId,
          position: (max._max.position ?? 0) + 1,
          reps: input.reps,
          duration_seconds: input.durationSeconds,
          weight_kg: input.weightKg,
        },
        select: setSelect,
      });
      return toWorkoutSet(row);
    });
  }

  async findForUser(id: string, userId: string): Promise<TrackingType | null> {
    const row = await this.prisma.sets.findFirst({
      where: { id, workouts: { user_id: userId } },
      select: { exercises: { select: { tracking_type: true } } },
    });
    return row ? row.exercises.tracking_type : null;
  }

  async update(id: string, input: UpdateSetRequest): Promise<WorkoutSet> {
    const row = await this.prisma.sets.update({
      where: { id },
      data: {
        reps: input.reps,
        duration_seconds: input.durationSeconds,
        weight_kg: input.weightKg,
      },
      select: setSelect,
    });
    return toWorkoutSet(row);
  }

  async deleteForUser(id: string, userId: string): Promise<boolean> {
    const result = await this.prisma.sets.deleteMany({
      where: { id, workouts: { user_id: userId } },
    });
    return result.count > 0;
  }
}
