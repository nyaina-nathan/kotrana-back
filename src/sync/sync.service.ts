import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../prisma/generated/client.js';
import {
  formatUtcDate,
  toUtcDate,
} from '../body-weights/body-weights.dates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SplitDays } from '../split/split.types.js';
import {
  syncBodyWeightDataSchema,
  syncExerciseDataSchema,
  syncSetDataSchema,
  syncSplitDataSchema,
  syncWorkoutDataSchema,
} from './sync.schemas.js';
import {
  SyncChangesRepository,
  type SyncChangeRow,
} from './sync-changes.repository.js';
import type {
  BodyWeightPullData,
  ExercisePullData,
  SetPullData,
  SplitPullData,
  SyncBuiltinExercise,
  SyncChangeInput,
  SyncEntity,
  SyncPullChange,
  SyncRejection,
  SyncRequest,
  SyncResponse,
  WorkoutPullData,
} from './sync.types.js';

const PULL_LIMIT = 500;

const ENTITY_ORDER: Record<SyncEntity, number> = {
  exercise: 0,
  split: 1,
  workout: 2,
  set: 3,
  bodyWeight: 4,
};

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

function reject(
  change: SyncChangeInput,
  code: string,
  message: string,
): SyncRejection {
  return { entity: change.entity, id: change.id, code, message };
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncChanges: SyncChangesRepository,
  ) {}

  async sync(userId: string, request: SyncRequest): Promise<SyncResponse> {
    const rejected: Array<{ index: number; rejection: SyncRejection }> = [];
    const ordered = request.changes
      .map((change, index) => ({ change, index }))
      .sort(
        (a, b) =>
          ENTITY_ORDER[a.change.entity] - ENTITY_ORDER[b.change.entity] ||
          a.index - b.index,
      );

    await this.prisma.$transaction(async (tx) => {
      for (const { change, index } of ordered) {
        const rejection = await this.applyChange(tx, userId, change);
        if (rejection) {
          rejected.push({ index, rejection });
        }
      }
    });

    const rows = await this.syncChanges.listSince(
      userId,
      request.cursor,
      PULL_LIMIT,
    );
    const hasMore = rows.length > PULL_LIMIT;
    const page = rows.slice(0, PULL_LIMIT);
    const changes = await this.resolveChanges(page);
    const cursor =
      changes.length > 0 ? changes[changes.length - 1].seq : request.cursor;

    const builtinExercises =
      request.cursor === 0 ? await this.listBuiltinExercises() : undefined;

    const rejectedIndexes = new Set(rejected.map(({ index }) => index));
    const accepted = request.changes
      .filter((_, index) => !rejectedIndexes.has(index))
      .map((change) => ({ entity: change.entity, id: change.id }));

    return {
      cursor,
      changes,
      rejected: rejected
        .sort((a, b) => a.index - b.index)
        .map(({ rejection }) => rejection),
      accepted,
      hasMore,
      ...(builtinExercises ? { builtinExercises } : {}),
    };
  }

  private async listBuiltinExercises(): Promise<SyncBuiltinExercise[]> {
    const rows = await this.prisma.exercises.findMany({
      where: { user_id: null },
      select: { id: true, name: true, tracking_type: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      trackingType: row.tracking_type,
    }));
  }

  private parse<T>(schema: z.ZodType<T>, data: unknown): Parsed<T> {
    const result = schema.safeParse(data);
    if (!result.success) {
      const details = result.error.issues
        .map((issue) => {
          const path = issue.path.join('.');
          return path ? `${path}: ${issue.message}` : issue.message;
        })
        .join('; ');
      return {
        ok: false,
        message: details ? `Invalid payload: ${details}` : 'Invalid payload',
      };
    }
    return { ok: true, value: result.data };
  }

  private async applyChange(
    tx: Prisma.TransactionClient,
    userId: string,
    change: SyncChangeInput,
  ): Promise<SyncRejection | null> {
    if (!z.uuid().safeParse(change.id).success) {
      return reject(change, 'invalid_payload', 'id must be a UUID');
    }

    switch (change.entity) {
      case 'exercise':
        return this.applyExercise(tx, userId, change);
      case 'split':
        return this.applySplit(tx, userId, change);
      case 'workout':
        return this.applyWorkout(tx, userId, change);
      case 'set':
        return this.applySet(tx, userId, change);
      case 'bodyWeight':
        return this.applyBodyWeight(tx, userId, change);
    }
  }

  private async applyExercise(
    tx: Prisma.TransactionClient,
    userId: string,
    change: SyncChangeInput,
  ): Promise<SyncRejection | null> {
    const existing = await tx.exercises.findUnique({
      where: { id: change.id },
      select: {
        id: true,
        user_id: true,
        name: true,
        tracking_type: true,
        archived_at: true,
      },
    });
    if (existing) {
      if (existing.user_id === null) {
        return reject(
          change,
          'forbidden',
          'Built-in exercises cannot be synced',
        );
      }
      if (existing.user_id !== userId) {
        return reject(change, 'forbidden', 'Exercise belongs to another user');
      }
    }

    if (change.op === 'delete') {
      if (!existing || existing.archived_at) {
        return null;
      }
      const now = new Date();
      await tx.exercises.update({
        where: { id: change.id },
        data: { archived_at: now, updated_at: now },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'exercise',
        entityId: change.id,
        op: 'delete',
      });
      return null;
    }

    const parsed = this.parse(syncExerciseDataSchema, change.data);
    if (!parsed.ok) {
      return reject(change, 'invalid_payload', parsed.message);
    }
    const { name, trackingType } = parsed.value;

    if (existing) {
      if (
        trackingType !== undefined &&
        trackingType !== existing.tracking_type
      ) {
        return reject(
          change,
          'invalid_payload',
          'trackingType cannot be changed',
        );
      }
      // Archived exercises stay archived so replaying an older create batch
      // cannot resurrect an exercise that was archived later.
      if (existing.archived_at) {
        return reject(change, 'archived', 'Exercise is archived');
      }
      if (name === existing.name) {
        return null;
      }
      const duplicate = await tx.exercises.findFirst({
        where: {
          user_id: userId,
          id: { not: change.id },
          name: { equals: name, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (duplicate) {
        return reject(change, 'duplicate_name', 'Exercise name already exists');
      }
      await tx.exercises.update({
        where: { id: change.id },
        data: { name, updated_at: new Date() },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'exercise',
        entityId: change.id,
        op: 'upsert',
      });
      return null;
    }

    if (trackingType === undefined) {
      return reject(
        change,
        'invalid_payload',
        'trackingType is required when creating an exercise',
      );
    }
    const duplicate = await tx.exercises.findFirst({
      where: {
        user_id: userId,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      return reject(change, 'duplicate_name', 'Exercise name already exists');
    }
    await tx.exercises.create({
      data: {
        id: change.id,
        user_id: userId,
        name,
        tracking_type: trackingType,
        updated_at: new Date(),
      },
    });
    await this.syncChanges.append(tx, {
      userId,
      entity: 'exercise',
      entityId: change.id,
      op: 'upsert',
    });
    return null;
  }

  private async applySplit(
    tx: Prisma.TransactionClient,
    userId: string,
    change: SyncChangeInput,
  ): Promise<SyncRejection | null> {
    const existing = await tx.splits.findUnique({
      where: { id: change.id },
      select: { id: true, user_id: true, deleted_at: true },
    });
    if (existing && existing.user_id !== userId) {
      return reject(change, 'forbidden', 'Split belongs to another user');
    }

    if (change.op === 'delete') {
      if (!existing || existing.deleted_at) {
        return null;
      }
      const now = new Date();
      await tx.splits.update({
        where: { id: change.id },
        data: { deleted_at: now, updated_at: now, is_active: false },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'split',
        entityId: change.id,
        op: 'delete',
      });
      return null;
    }

    const parsed = this.parse(syncSplitDataSchema, change.data);
    if (!parsed.ok) {
      return reject(change, 'invalid_payload', parsed.message);
    }
    const data = parsed.value;
    const duplicate = await tx.splits.findFirst({
      where: {
        user_id: userId,
        deleted_at: null,
        id: { not: change.id },
        name: { equals: data.name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      return reject(change, 'duplicate_name', 'Split name already exists');
    }

    const now = new Date();
    if (data.isActive) {
      const active = await tx.splits.findMany({
        where: {
          user_id: userId,
          is_active: true,
          deleted_at: null,
          id: { not: change.id },
        },
        select: { id: true },
      });
      if (active.length > 0) {
        await tx.splits.updateMany({
          where: { id: { in: active.map((row) => row.id) } },
          data: { is_active: false, updated_at: now },
        });
        for (const row of active) {
          await this.syncChanges.append(tx, {
            userId,
            entity: 'split',
            entityId: row.id,
            op: 'upsert',
          });
        }
      }
    }

    if (existing) {
      await tx.splits.update({
        where: { id: change.id },
        data: {
          name: data.name,
          days: data.days as unknown as Prisma.InputJsonValue,
          is_active: data.isActive,
          deleted_at: null,
          updated_at: now,
        },
      });
    } else {
      const createdAt = data.createdAt ? new Date(data.createdAt) : now;
      await tx.splits.create({
        data: {
          id: change.id,
          user_id: userId,
          name: data.name,
          days: data.days as unknown as Prisma.InputJsonValue,
          is_active: data.isActive,
          created_at: createdAt,
          updated_at: now,
        },
      });
    }
    await this.syncChanges.append(tx, {
      userId,
      entity: 'split',
      entityId: change.id,
      op: 'upsert',
    });
    return null;
  }

  private async applyWorkout(
    tx: Prisma.TransactionClient,
    userId: string,
    change: SyncChangeInput,
  ): Promise<SyncRejection | null> {
    const existing = await tx.workouts.findUnique({
      where: { id: change.id },
      select: { id: true, user_id: true, deleted_at: true },
    });
    if (existing && existing.user_id !== userId) {
      return reject(change, 'forbidden', 'Workout belongs to another user');
    }

    if (change.op === 'delete') {
      if (!existing || existing.deleted_at) {
        return null;
      }
      const now = new Date();
      await tx.workouts.update({
        where: { id: change.id },
        data: { deleted_at: now, updated_at: now },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'workout',
        entityId: change.id,
        op: 'delete',
      });
      return null;
    }

    const parsed = this.parse(syncWorkoutDataSchema, change.data);
    if (!parsed.ok) {
      return reject(change, 'invalid_payload', parsed.message);
    }
    const data = parsed.value;
    const performedAt = new Date(data.performedAt);
    const finishedAt = data.finishedAt ? new Date(data.finishedAt) : null;
    if (finishedAt && finishedAt.getTime() < performedAt.getTime()) {
      return reject(
        change,
        'invalid_payload',
        'finishedAt must not be before performedAt',
      );
    }
    const durationMinutes = data.durationMinutes ?? 0;
    const notes = data.notes ?? null;
    const now = new Date();

    if (existing) {
      await tx.workouts.update({
        where: { id: change.id },
        data: {
          performed_at: performedAt,
          finished_at: finishedAt,
          duration_minutes: durationMinutes,
          notes,
          deleted_at: null,
          updated_at: now,
        },
      });
      if (existing.deleted_at) {
        // Restoring a soft-deleted workout must re-emit its sets so devices
        // that already dropped them locally converge again.
        const restoredSets = await tx.sets.findMany({
          where: { workout_id: change.id, deleted_at: null },
          select: { id: true },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        for (const set of restoredSets) {
          await this.syncChanges.append(tx, {
            userId,
            entity: 'set',
            entityId: set.id,
            op: 'upsert',
          });
        }
      }
    } else {
      await tx.workouts.create({
        data: {
          id: change.id,
          user_id: userId,
          performed_at: performedAt,
          finished_at: finishedAt,
          duration_minutes: durationMinutes,
          notes,
          updated_at: now,
        },
      });
    }
    await this.syncChanges.append(tx, {
      userId,
      entity: 'workout',
      entityId: change.id,
      op: 'upsert',
    });
    return null;
  }

  private async applySet(
    tx: Prisma.TransactionClient,
    userId: string,
    change: SyncChangeInput,
  ): Promise<SyncRejection | null> {
    const existing = await tx.sets.findUnique({
      where: { id: change.id },
      select: {
        id: true,
        deleted_at: true,
        weight_unit: true,
        workouts: { select: { user_id: true } },
      },
    });
    if (existing && existing.workouts.user_id !== userId) {
      return reject(change, 'forbidden', 'Set belongs to another user');
    }

    if (change.op === 'delete') {
      if (!existing || existing.deleted_at) {
        return null;
      }
      const now = new Date();
      await tx.sets.update({
        where: { id: change.id },
        data: { deleted_at: now, updated_at: now },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'set',
        entityId: change.id,
        op: 'delete',
      });
      return null;
    }

    const parsed = this.parse(syncSetDataSchema, change.data);
    if (!parsed.ok) {
      return reject(change, 'invalid_payload', parsed.message);
    }
    const data = parsed.value;

    const workout = await tx.workouts.findUnique({
      where: { id: data.workoutId },
      select: { user_id: true, deleted_at: true },
    });
    if (!workout || workout.user_id !== userId) {
      return reject(change, 'invalid_reference', 'Workout not found');
    }
    if (workout.deleted_at) {
      return reject(change, 'parent_deleted', 'Workout has been deleted');
    }

    const exercise = await tx.exercises.findUnique({
      where: { id: data.exerciseId },
      select: { user_id: true, tracking_type: true, archived_at: true },
    });
    if (
      !exercise ||
      (exercise.user_id !== null && exercise.user_id !== userId)
    ) {
      return reject(change, 'unknown_exercise', 'Exercise not found');
    }
    if (exercise.archived_at && !existing) {
      return reject(change, 'unknown_exercise', 'Exercise is archived');
    }

    const reps = data.reps ?? null;
    const durationSeconds = data.durationSeconds ?? null;
    if ((reps === null) === (durationSeconds === null)) {
      return reject(
        change,
        'invalid_payload',
        'Provide exactly one of reps or durationSeconds',
      );
    }
    if (exercise.tracking_type === 'reps' && reps === null) {
      return reject(
        change,
        'tracking_type_mismatch',
        'This exercise tracks reps; provide reps',
      );
    }
    if (exercise.tracking_type === 'duration' && durationSeconds === null) {
      return reject(
        change,
        'tracking_type_mismatch',
        'This exercise tracks duration; provide durationSeconds',
      );
    }
    const weightKg = data.weightKg ?? null;
    const weightUnit =
      data.weightUnit ?? (existing?.weight_unit === 'lbs' ? 'lbs' : 'kg');
    const now = new Date();

    if (existing) {
      await tx.sets.update({
        where: { id: change.id },
        data: {
          workout_id: data.workoutId,
          exercise_id: data.exerciseId,
          position: data.position,
          reps,
          duration_seconds: durationSeconds,
          weight_kg: weightKg,
          weight_unit: weightUnit,
          deleted_at: null,
          updated_at: now,
        },
      });
    } else {
      await tx.sets.create({
        data: {
          id: change.id,
          workout_id: data.workoutId,
          exercise_id: data.exerciseId,
          position: data.position,
          reps,
          duration_seconds: durationSeconds,
          weight_kg: weightKg,
          weight_unit: weightUnit,
          updated_at: now,
        },
      });
    }
    await this.syncChanges.append(tx, {
      userId,
      entity: 'set',
      entityId: change.id,
      op: 'upsert',
    });
    return null;
  }

  private async applyBodyWeight(
    tx: Prisma.TransactionClient,
    userId: string,
    change: SyncChangeInput,
  ): Promise<SyncRejection | null> {
    if (change.op === 'delete') {
      return reject(
        change,
        'unsupported_operation',
        'Body weight entries cannot be deleted',
      );
    }

    const parsed = this.parse(syncBodyWeightDataSchema, change.data);
    if (!parsed.ok) {
      return reject(change, 'invalid_payload', parsed.message);
    }
    const data = parsed.value;
    const weightKg = Math.round(data.weightKg * 1000) / 1000;
    const createdAt = data.createdAt ? new Date(data.createdAt) : null;

    const existing = await tx.body_weights.findUnique({
      where: { id: change.id },
      select: {
        user_id: true,
        weight_kg: true,
        measured_on: true,
        created_at: true,
      },
    });
    if (existing) {
      if (existing.user_id !== userId) {
        return reject(
          change,
          'forbidden',
          'Body weight belongs to another user',
        );
      }
      const identical =
        existing.weight_kg.toNumber() === weightKg &&
        formatUtcDate(existing.measured_on) === data.measuredOn &&
        (!createdAt || existing.created_at.getTime() === createdAt.getTime());
      if (!identical) {
        return reject(
          change,
          'conflict',
          'Body weight entries cannot be changed',
        );
      }
      return null;
    }

    await tx.body_weights.create({
      data: {
        id: change.id,
        user_id: userId,
        weight_kg: weightKg,
        measured_on: toUtcDate(data.measuredOn),
        ...(createdAt ? { created_at: createdAt } : {}),
      },
    });
    await this.syncChanges.append(tx, {
      userId,
      entity: 'bodyWeight',
      entityId: change.id,
      op: 'upsert',
    });
    return null;
  }

  private async resolveChanges(
    rows: SyncChangeRow[],
  ): Promise<SyncPullChange[]> {
    const ids: Record<SyncEntity, Set<string>> = {
      exercise: new Set(),
      split: new Set(),
      workout: new Set(),
      set: new Set(),
      bodyWeight: new Set(),
    };
    for (const row of rows) {
      if (row.entity in ids) {
        ids[row.entity as SyncEntity].add(row.entity_id);
      }
    }

    const [exercises, splits, workouts, sets, bodyWeights] = await Promise.all([
      this.prisma.exercises.findMany({
        where: { id: { in: [...ids.exercise] } },
        select: {
          id: true,
          user_id: true,
          name: true,
          tracking_type: true,
          archived_at: true,
        },
      }),
      this.prisma.splits.findMany({
        where: { id: { in: [...ids.split] } },
        select: {
          id: true,
          name: true,
          days: true,
          is_active: true,
          created_at: true,
          updated_at: true,
          deleted_at: true,
        },
      }),
      this.prisma.workouts.findMany({
        where: { id: { in: [...ids.workout] } },
        select: {
          id: true,
          performed_at: true,
          finished_at: true,
          duration_minutes: true,
          notes: true,
          updated_at: true,
          deleted_at: true,
        },
      }),
      this.prisma.sets.findMany({
        where: { id: { in: [...ids.set] } },
        select: {
          id: true,
          workout_id: true,
          exercise_id: true,
          position: true,
          reps: true,
          duration_seconds: true,
          weight_kg: true,
          weight_unit: true,
          deleted_at: true,
        },
      }),
      this.prisma.body_weights.findMany({
        where: { id: { in: [...ids.bodyWeight] } },
        select: {
          id: true,
          weight_kg: true,
          measured_on: true,
          created_at: true,
        },
      }),
    ]);

    const exerciseMap = new Map(exercises.map((row) => [row.id, row]));
    const splitMap = new Map(splits.map((row) => [row.id, row]));
    const workoutMap = new Map(workouts.map((row) => [row.id, row]));
    const setMap = new Map(sets.map((row) => [row.id, row]));
    const bodyWeightMap = new Map(bodyWeights.map((row) => [row.id, row]));

    return rows.map((row): SyncPullChange => {
      const seq = Number(row.seq);
      const entity = row.entity as SyncEntity;
      const base = { seq, entity, id: row.entity_id };

      if (entity === 'exercise') {
        const exercise = exerciseMap.get(row.entity_id);
        if (!exercise) {
          return { ...base, op: 'delete', data: null };
        }
        const data: ExercisePullData = {
          name: exercise.name,
          trackingType: exercise.tracking_type,
          isCustom: exercise.user_id !== null,
          archivedAt: exercise.archived_at
            ? exercise.archived_at.toISOString()
            : null,
        };
        return { ...base, op: 'upsert', data };
      }

      if (entity === 'split') {
        const split = splitMap.get(row.entity_id);
        if (!split || split.deleted_at) {
          return { ...base, op: 'delete', data: null };
        }
        const data: SplitPullData = {
          name: split.name,
          days: split.days as unknown as SplitDays,
          isActive: split.is_active,
          createdAt: split.created_at.toISOString(),
          updatedAt: split.updated_at.toISOString(),
        };
        return { ...base, op: 'upsert', data };
      }

      if (entity === 'workout') {
        const workout = workoutMap.get(row.entity_id);
        if (!workout || workout.deleted_at) {
          return { ...base, op: 'delete', data: null };
        }
        const data: WorkoutPullData = {
          performedAt: workout.performed_at.toISOString(),
          finishedAt: workout.finished_at
            ? workout.finished_at.toISOString()
            : null,
          durationMinutes: workout.duration_minutes,
          notes: workout.notes,
          updatedAt: workout.updated_at.toISOString(),
        };
        return { ...base, op: 'upsert', data };
      }

      if (entity === 'bodyWeight') {
        const bodyWeight = bodyWeightMap.get(row.entity_id);
        if (!bodyWeight) {
          return { ...base, op: 'delete', data: null };
        }
        const data: BodyWeightPullData = {
          weightKg: bodyWeight.weight_kg.toNumber(),
          measuredOn: formatUtcDate(bodyWeight.measured_on),
          createdAt: bodyWeight.created_at.toISOString(),
        };
        return { ...base, op: 'upsert', data };
      }

      const set = setMap.get(row.entity_id);
      if (!set || set.deleted_at) {
        return { ...base, op: 'delete', data: null };
      }
      const data: SetPullData = {
        workoutId: set.workout_id,
        exerciseId: set.exercise_id,
        position: set.position,
        reps: set.reps,
        durationSeconds: set.duration_seconds,
        weightKg: set.weight_kg === null ? null : set.weight_kg.toNumber(),
        weightUnit: set.weight_unit === 'lbs' ? 'lbs' : 'kg',
      };
      return { ...base, op: 'upsert', data };
    });
  }
}
