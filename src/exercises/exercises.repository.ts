import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { libraryImageUrl } from '../library/library.images.js';
import { SyncChangesRepository } from '../sync/sync-changes.repository.js';
import type { Exercise, TrackingType } from './exercises.types.js';

const exerciseSelect = {
  id: true,
  user_id: true,
  library_exercise_id: true,
  name: true,
  tracking_type: true,
  archived_at: true,
  library_exercises: {
    select: {
      images: true,
      primary_muscles: true,
      equipment: true,
      level: true,
    },
  },
} satisfies Prisma.exercisesSelect;

type ExerciseRow = Prisma.exercisesGetPayload<{
  select: typeof exerciseSelect;
}>;

export interface ExerciseRecord {
  id: string;
  userId: string;
  libraryExerciseId: string;
  name: string;
  trackingType: TrackingType;
  archivedAt: Date | null;
}

function toExercise(row: ExerciseRow): Exercise {
  return {
    id: row.id,
    libraryExerciseId: row.library_exercise_id,
    name: row.name,
    trackingType: row.tracking_type,
    imageUrl: libraryImageUrl(row.library_exercises.images),
    primaryMuscles: row.library_exercises.primary_muscles,
    equipment: row.library_exercises.equipment,
    level: row.library_exercises.level,
  };
}

function toRecord(row: ExerciseRow): ExerciseRecord {
  return {
    id: row.id,
    userId: row.user_id,
    libraryExerciseId: row.library_exercise_id,
    name: row.name,
    trackingType: row.tracking_type,
    archivedAt: row.archived_at,
  };
}

@Injectable()
export class ExercisesRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncChanges: SyncChangesRepository,
  ) {}

  async listVisible(userId: string, search?: string): Promise<Exercise[]> {
    const rows = await this.prisma.exercises.findMany({
      where: {
        user_id: userId,
        archived_at: null,
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      select: exerciseSelect,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toExercise);
  }

  async findById(id: string): Promise<ExerciseRecord | null> {
    const row = await this.prisma.exercises.findUnique({
      where: { id },
      select: exerciseSelect,
    });
    return row ? toRecord(row) : null;
  }

  async addFromLibrary(
    userId: string,
    libraryExerciseId: string,
  ): Promise<Exercise> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const libraryExercise = await tx.library_exercises.findUnique({
          where: { id: libraryExerciseId },
          select: { id: true, name: true },
        });
        if (!libraryExercise) {
          throw new NotFoundException('Library exercise not found');
        }

        const existing = await tx.exercises.findUnique({
          where: {
            user_id_library_exercise_id: {
              user_id: userId,
              library_exercise_id: libraryExercise.id,
            },
          },
          select: exerciseSelect,
        });
        if (existing && existing.archived_at === null) {
          throw new ConflictException('Exercise already added');
        }

        let row: ExerciseRow;
        if (existing) {
          row = await tx.exercises.update({
            where: { id: existing.id },
            data: { archived_at: null, updated_at: new Date() },
            select: exerciseSelect,
          });
        } else {
          row = await tx.exercises.create({
            data: {
              user_id: userId,
              library_exercise_id: libraryExercise.id,
              name: libraryExercise.name,
              updated_at: new Date(),
            },
            select: exerciseSelect,
          });
        }

        await this.syncChanges.append(tx, {
          userId,
          entity: 'exercise',
          entityId: row.id,
          op: 'upsert',
        });
        return toExercise(row);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Exercise already added');
      }
      throw error;
    }
  }

  async updateTrackingType(
    id: string,
    userId: string,
    trackingType: TrackingType,
  ): Promise<Exercise | null> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.exercises.updateMany({
        where: { id, user_id: userId, archived_at: null },
        data: { tracking_type: trackingType, updated_at: new Date() },
      });
      if (result.count === 0) {
        return null;
      }
      const row = await tx.exercises.findUnique({
        where: { id },
        select: exerciseSelect,
      });
      if (!row) {
        return null;
      }
      await this.syncChanges.append(tx, {
        userId,
        entity: 'exercise',
        entityId: row.id,
        op: 'upsert',
      });
      return toExercise(row);
    });
  }

  async archive(id: string, userId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const result = await tx.exercises.updateMany({
        where: { id, user_id: userId, archived_at: null },
        data: { archived_at: now, updated_at: now },
      });
      if (result.count === 0) {
        return false;
      }
      await this.syncChanges.append(tx, {
        userId,
        entity: 'exercise',
        entityId: id,
        op: 'delete',
      });
      return true;
    });
  }
}
