import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SyncChangesRepository } from '../sync/sync-changes.repository.js';
import type { Split, SplitDays } from './split.types.js';

const splitSelect = {
  id: true,
  name: true,
  days: true,
  is_active: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.splitsSelect;

type SplitRow = Prisma.splitsGetPayload<{ select: typeof splitSelect }>;

export interface SplitInput {
  name: string;
  days: SplitDays;
  isActive?: boolean;
}

export interface SplitUpdate {
  name?: string;
  days?: SplitDays;
  isActive?: boolean;
}

export interface SplitRecord extends Split {
  userId: string;
}

function toSplit(row: SplitRow): Split {
  return {
    id: row.id,
    name: row.name,
    days: row.days as unknown as SplitDays,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRecord(row: SplitRow & { user_id: string }): SplitRecord {
  return { ...toSplit(row), userId: row.user_id };
}

@Injectable()
export class SplitRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncChanges: SyncChangesRepository,
  ) {}

  async list(userId: string): Promise<Split[]> {
    const rows = await this.prisma.splits.findMany({
      where: { user_id: userId, deleted_at: null },
      select: splitSelect,
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toSplit);
  }

  async findActive(userId: string): Promise<Split | null> {
    const row = await this.prisma.splits.findFirst({
      where: { user_id: userId, is_active: true, deleted_at: null },
      select: splitSelect,
    });
    return row ? toSplit(row) : null;
  }

  async findById(id: string): Promise<SplitRecord | null> {
    const row = await this.prisma.splits.findFirst({
      where: { id, deleted_at: null },
      select: { ...splitSelect, user_id: true },
    });
    return row ? toRecord(row) : null;
  }

  async create(userId: string, input: SplitInput): Promise<Split> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        if (input.isActive) {
          await this.deactivateOtherSplits(tx, userId, undefined, now);
        }
        const row = await tx.splits.create({
          data: {
            user_id: userId,
            name: input.name,
            days: input.days as unknown as Prisma.InputJsonValue,
            is_active: input.isActive ?? false,
            updated_at: now,
          },
          select: splitSelect,
        });
        await this.syncChanges.append(tx, {
          userId,
          entity: 'split',
          entityId: row.id,
          op: 'upsert',
        });
        return toSplit(row);
      });
    } catch (error) {
      this.rethrowDuplicateName(error);
    }
  }

  async update(id: string, userId: string, input: SplitUpdate): Promise<Split> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        if (input.isActive === true) {
          await this.deactivateOtherSplits(tx, userId, id, now);
        }
        const row = await tx.splits.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.days !== undefined
              ? { days: input.days as unknown as Prisma.InputJsonValue }
              : {}),
            ...(input.isActive !== undefined
              ? { is_active: input.isActive }
              : {}),
            updated_at: now,
          },
          select: splitSelect,
        });
        await this.syncChanges.append(tx, {
          userId,
          entity: 'split',
          entityId: row.id,
          op: 'upsert',
        });
        return toSplit(row);
      });
    } catch (error) {
      this.rethrowDuplicateName(error);
    }
  }

  async remove(id: string, userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.splits.update({
        where: { id },
        data: { deleted_at: now, updated_at: now, is_active: false },
      });
      await this.syncChanges.append(tx, {
        userId,
        entity: 'split',
        entityId: id,
        op: 'delete',
      });
    });
  }

  private async deactivateOtherSplits(
    tx: Prisma.TransactionClient,
    userId: string,
    excludeId: string | undefined,
    now: Date,
  ): Promise<void> {
    const active = await tx.splits.findMany({
      where: {
        user_id: userId,
        is_active: true,
        deleted_at: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (active.length === 0) {
      return;
    }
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

  private rethrowDuplicateName(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('Split name already exists');
    }
    throw error;
  }
}
