import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SyncChangesRepository } from '../sync/sync-changes.repository.js';
import type { Exercise, TrackingType } from './exercises.types.js';

const exerciseSelect = {
  id: true,
  user_id: true,
  name: true,
  tracking_type: true,
  archived_at: true,
} satisfies Prisma.exercisesSelect;

type ExerciseRow = Prisma.exercisesGetPayload<{
  select: typeof exerciseSelect;
}>;

export interface ExerciseRecord {
  id: string;
  userId: string | null;
  name: string;
  trackingType: TrackingType;
  archivedAt: Date | null;
}

function toExercise(row: ExerciseRow): Exercise {
  return {
    id: row.id,
    name: row.name,
    trackingType: row.tracking_type,
    isCustom: row.user_id !== null,
  };
}

function toRecord(row: ExerciseRow): ExerciseRecord {
  return {
    id: row.id,
    userId: row.user_id,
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
        archived_at: null,
        OR: [{ user_id: null }, { user_id: userId }],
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

  async create(
    userId: string,
    input: { name: string; trackingType: TrackingType },
  ): Promise<Exercise> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.exercises.create({
          data: {
            user_id: userId,
            name: input.name,
            tracking_type: input.trackingType,
            updated_at: new Date(),
          },
          select: exerciseSelect,
        });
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
        throw new ConflictException('Exercise already exists');
      }
      throw error;
    }
  }

  async rename(id: string, userId: string, name: string): Promise<Exercise> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.exercises.update({
          where: { id },
          data: { name, updated_at: new Date() },
          select: exerciseSelect,
        });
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
        throw new ConflictException('Exercise already exists');
      }
      throw error;
    }
  }

  async archive(id: string, userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.exercises.update({
        where: { id },
        data: { archived_at: now, updated_at: now },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'exercise',
        entityId: id,
        op: 'delete',
      });
    });
  }
}
