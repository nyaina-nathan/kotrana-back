import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TrackingType } from '../exercises/exercises.types.js';
import { SyncChangesRepository } from '../sync/sync-changes.repository.js';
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncChanges: SyncChangesRepository,
  ) {}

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
      // position; the owner filter also hides other users' deleted workouts.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM workouts
        WHERE id = ${workoutId}::uuid
          AND user_id = ${userId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new NotFoundException('Workout not found');
      }

      const max = await tx.sets.aggregate({
        where: { workout_id: workoutId, deleted_at: null },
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
          weight_unit: input.weightUnit ?? 'kg',
          updated_at: new Date(),
        },
        select: setSelect,
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'set',
        entityId: row.id,
        op: 'upsert',
      });
      return toWorkoutSet(row);
    });
  }

  async findForUser(id: string, userId: string): Promise<TrackingType | null> {
    const row = await this.prisma.sets.findFirst({
      where: {
        id,
        deleted_at: null,
        workouts: { user_id: userId, deleted_at: null },
      },
      select: { exercises: { select: { tracking_type: true } } },
    });
    return row ? row.exercises.tracking_type : null;
  }

  async update(
    id: string,
    userId: string,
    input: UpdateSetRequest,
  ): Promise<WorkoutSet | null> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.sets.updateMany({
        where: {
          id,
          deleted_at: null,
          workouts: { user_id: userId, deleted_at: null },
        },
        data: {
          reps: input.reps,
          duration_seconds: input.durationSeconds,
          weight_kg: input.weightKg,
          weight_unit: input.weightUnit,
          updated_at: new Date(),
        },
      });
      if (result.count === 0) {
        return null;
      }
      const row = await tx.sets.findUnique({
        where: { id },
        select: setSelect,
      });
      if (!row) {
        return null;
      }
      await this.syncChanges.append(tx, {
        userId,
        entity: 'set',
        entityId: id,
        op: 'upsert',
      });
      return toWorkoutSet(row);
    });
  }

  async deleteForUser(id: string, userId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const result = await tx.sets.updateMany({
        where: {
          id,
          deleted_at: null,
          workouts: { user_id: userId, deleted_at: null },
        },
        data: { deleted_at: now, updated_at: now },
      });
      if (result.count === 0) {
        return false;
      }
      await this.syncChanges.append(tx, {
        userId,
        entity: 'set',
        entityId: id,
        op: 'delete',
      });
      return true;
    });
  }
}
