import { Injectable } from '@nestjs/common';
import type { TrackingType } from '../exercises/exercises.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  LastWorkout,
  Progress,
  ProgressHistoryEntry,
} from './progress.types.js';

export interface ProgressFilters {
  from?: Date;
  to?: Date;
}

@Injectable()
export class ProgressRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findLastPerformance(
    userId: string,
    exerciseId: string,
    excludeWorkoutId?: string,
  ): Promise<LastWorkout | null> {
    const workout = await this.prisma.workouts.findFirst({
      where: {
        user_id: userId,
        deleted_at: null,
        sets: { some: { exercise_id: exerciseId, deleted_at: null } },
        ...(excludeWorkoutId ? { id: { not: excludeWorkoutId } } : {}),
      },
      orderBy: [{ performed_at: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        performed_at: true,
        sets: {
          where: { exercise_id: exerciseId, deleted_at: null },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          select: {
            position: true,
            reps: true,
            duration_seconds: true,
            weight_kg: true,
            weight_unit: true,
          },
        },
      },
    });
    if (!workout) {
      return null;
    }

    const sets = workout.sets.map((set) => ({
      position: set.position,
      reps: set.reps,
      durationSeconds: set.duration_seconds,
      weightKg: set.weight_kg === null ? null : set.weight_kg.toNumber(),
      weightUnit:
        set.weight_unit === 'lbs' ? ('lbs' as const) : ('kg' as const),
    }));

    return {
      workoutId: workout.id,
      performedAt: workout.performed_at,
      sets,
      total: sets.reduce(
        (sum, set) => sum + (set.reps ?? set.durationSeconds ?? 0),
        0,
      ),
    };
  }

  async findProgress(
    userId: string,
    exerciseId: string,
    unit: TrackingType,
    filters: ProgressFilters,
  ): Promise<Progress> {
    const workouts = await this.prisma.workouts.findMany({
      where: {
        user_id: userId,
        deleted_at: null,
        finished_at: { not: null },
        sets: { some: { exercise_id: exerciseId, deleted_at: null } },
        ...(filters.from || filters.to
          ? {
              performed_at: {
                ...(filters.from ? { gte: filters.from } : {}),
                ...(filters.to ? { lte: filters.to } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ performed_at: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        performed_at: true,
        sets: {
          where: { exercise_id: exerciseId, deleted_at: null },
          select: { reps: true, duration_seconds: true },
        },
      },
    });

    const history: ProgressHistoryEntry[] = workouts.map((workout) => {
      const values = workout.sets.map(
        (set) => (unit === 'reps' ? set.reps : set.duration_seconds) ?? 0,
      );
      return {
        workoutId: workout.id,
        performedAt: workout.performed_at,
        total: values.reduce((sum, value) => sum + value, 0),
        bestSet: values.reduce((max, value) => Math.max(max, value), 0),
      };
    });

    const personalBest = history.reduce(
      (best, entry) => ({
        bestSet: Math.max(best.bestSet, entry.bestSet),
        bestTotal: Math.max(best.bestTotal, entry.total),
      }),
      { bestSet: 0, bestTotal: 0 },
    );

    return { exerciseId, unit, personalBest, history };
  }
}
