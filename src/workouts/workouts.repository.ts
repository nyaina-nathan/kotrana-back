import { Injectable } from '@nestjs/common';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SyncChangesRepository } from '../sync/sync-changes.repository.js';
import {
  setSelect,
  toWorkout,
  toWorkoutSet,
  workoutSelect,
} from './workouts.mappers.js';
import type {
  FinishExercise,
  FinishResult,
  PaginatedWorkouts,
  Workout,
  WorkoutDetail,
  WorkoutListItem,
} from './workouts.types.js';

export interface CreateWorkoutInput {
  performedAt?: Date;
  notes?: string;
}

export interface UpdateWorkoutInput {
  performedAt?: Date;
  notes?: string;
}

export interface ListWorkoutsFilters {
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

@Injectable()
export class WorkoutsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncChanges: SyncChangesRepository,
  ) {}

  async create(userId: string, input: CreateWorkoutInput): Promise<Workout> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.workouts.create({
        data: {
          user_id: userId,
          performed_at: input.performedAt,
          notes: input.notes,
          updated_at: new Date(),
        },
        select: workoutSelect,
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'workout',
        entityId: row.id,
        op: 'upsert',
      });
      return toWorkout(row);
    });
  }

  async list(
    userId: string,
    filters: ListWorkoutsFilters,
  ): Promise<PaginatedWorkouts> {
    const where: Prisma.workoutsWhereInput = {
      user_id: userId,
      deleted_at: null,
      ...(filters.from || filters.to
        ? {
            performed_at: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.workouts.findMany({
        where,
        select: {
          ...workoutSelect,
          _count: { select: { sets: { where: { deleted_at: null } } } },
        },
        orderBy: [{ performed_at: 'desc' }, { id: 'desc' }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      this.prisma.workouts.count({ where }),
    ]);

    const exerciseCounts = await this.countExercises(rows.map((row) => row.id));
    const data: WorkoutListItem[] = rows.map((row) => ({
      ...toWorkout(row),
      exerciseCount: exerciseCounts.get(row.id) ?? 0,
      setCount: row._count.sets,
    }));

    return { data, page: filters.page, limit: filters.limit, total };
  }

  private async countExercises(
    workoutIds: string[],
  ): Promise<Map<string, number>> {
    if (workoutIds.length === 0) {
      return new Map();
    }

    const groups = await this.prisma.sets.groupBy({
      by: ['workout_id', 'exercise_id'],
      where: { workout_id: { in: workoutIds }, deleted_at: null },
    });

    const counts = new Map<string, number>();
    for (const group of groups) {
      counts.set(group.workout_id, (counts.get(group.workout_id) ?? 0) + 1);
    }
    return counts;
  }

  async findDetail(id: string, userId: string): Promise<WorkoutDetail | null> {
    const row = await this.prisma.workouts.findFirst({
      where: { id, user_id: userId, deleted_at: null },
      select: {
        ...workoutSelect,
        sets: {
          where: { deleted_at: null },
          select: setSelect,
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!row) {
      return null;
    }
    return { ...toWorkout(row), sets: row.sets.map(toWorkoutSet) };
  }

  async update(
    id: string,
    userId: string,
    input: UpdateWorkoutInput,
  ): Promise<Workout | null> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.workouts.updateMany({
        where: { id, user_id: userId, deleted_at: null },
        data: {
          performed_at: input.performedAt,
          notes: input.notes,
          updated_at: new Date(),
        },
      });
      if (updated.count === 0) {
        return null;
      }

      const row = await tx.workouts.findUnique({
        where: { id },
        select: workoutSelect,
      });
      if (!row) {
        return null;
      }
      await this.syncChanges.append(tx, {
        userId,
        entity: 'workout',
        entityId: id,
        op: 'upsert',
      });
      return toWorkout(row);
    });
  }

  async delete(id: string, userId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const result = await tx.workouts.updateMany({
        where: { id, user_id: userId, deleted_at: null },
        data: { deleted_at: now, updated_at: now },
      });
      if (result.count === 0) {
        return false;
      }
      await this.syncChanges.append(tx, {
        userId,
        entity: 'workout',
        entityId: id,
        op: 'delete',
      });
      return true;
    });
  }

  async finish(
    id: string,
    userId: string,
    requestedFinishedAt?: Date,
    requestedDurationMinutes?: number,
  ): Promise<FinishResult | null> {
    return this.prisma.$transaction(async (tx) => {
      const workout = await tx.workouts.findFirst({
        where: { id, user_id: userId, deleted_at: null },
        select: {
          id: true,
          performed_at: true,
          finished_at: true,
          duration_minutes: true,
          sets: {
            where: { deleted_at: null },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: {
              exercise_id: true,
              reps: true,
              duration_seconds: true,
              exercises: { select: { name: true, tracking_type: true } },
            },
          },
        },
      });
      if (!workout) {
        return null;
      }

      const finishedAt =
        workout.finished_at ?? requestedFinishedAt ?? new Date();
      let durationMinutes = workout.duration_minutes;
      if (workout.finished_at === null) {
        durationMinutes =
          requestedDurationMinutes ??
          Math.max(
            0,
            Math.round(
              (finishedAt.getTime() - workout.performed_at.getTime()) / 60000,
            ),
          );
        await tx.workouts.update({
          where: { id: workout.id },
          data: {
            finished_at: finishedAt,
            duration_minutes: durationMinutes,
            updated_at: new Date(),
          },
        });
        await this.syncChanges.append(tx, {
          userId,
          entity: 'workout',
          entityId: workout.id,
          op: 'upsert',
        });
      }

      const totals = new Map<
        string,
        { name: string; unit: 'reps' | 'duration'; total: number }
      >();
      for (const set of workout.sets) {
        const unit = set.exercises.tracking_type;
        const value = (unit === 'reps' ? set.reps : set.duration_seconds) ?? 0;
        const entry = totals.get(set.exercise_id);
        if (entry) {
          entry.total += value;
        } else {
          totals.set(set.exercise_id, {
            name: set.exercises.name,
            unit,
            total: value,
          });
        }
      }

      const exercises: FinishExercise[] = [];
      for (const [exerciseId, entry] of totals) {
        const previousWorkout = await tx.workouts.findFirst({
          where: {
            user_id: userId,
            finished_at: { not: null },
            id: { not: workout.id },
            deleted_at: null,
            sets: { some: { exercise_id: exerciseId, deleted_at: null } },
          },
          orderBy: [{ performed_at: 'desc' }, { id: 'desc' }],
          select: { id: true },
        });

        let previousTotal: number | null = null;
        if (previousWorkout) {
          const sum = await tx.sets.aggregate({
            where: {
              workout_id: previousWorkout.id,
              exercise_id: exerciseId,
              deleted_at: null,
            },
            _sum: { reps: true, duration_seconds: true },
          });
          previousTotal =
            entry.unit === 'reps'
              ? (sum._sum.reps ?? 0)
              : (sum._sum.duration_seconds ?? 0);
        }

        exercises.push({
          exerciseId,
          name: entry.name,
          unit: entry.unit,
          previousTotal,
          total: entry.total,
          difference:
            previousTotal === null ? null : entry.total - previousTotal,
        });
      }

      return {
        id: workout.id,
        finishedAt,
        durationMinutes,
        exercises,
      };
    });
  }
}
