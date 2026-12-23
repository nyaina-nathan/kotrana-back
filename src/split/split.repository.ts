import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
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

function toRecord(row: SplitRow, userId: string): SplitRecord {
  return { ...toSplit(row), userId };
}

@Injectable()
export class SplitRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<Split[]> {
    const rows = await this.prisma.splits.findMany({
      where: { user_id: userId },
      select: splitSelect,
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toSplit);
  }

  async findActive(userId: string): Promise<Split | null> {
    const row = await this.prisma.splits.findFirst({
      where: { user_id: userId, is_active: true },
      select: splitSelect,
    });
    return row ? toSplit(row) : null;
  }

  async findById(id: string): Promise<SplitRecord | null> {
    const row = await this.prisma.splits.findUnique({
      where: { id },
      select: { ...splitSelect, user_id: true },
    });
    return row ? toRecord(row, row.user_id) : null;
  }

  async create(userId: string, input: SplitInput): Promise<Split> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (input.isActive) {
          await tx.splits.updateMany({
            where: { user_id: userId, is_active: true },
            data: { is_active: false },
          });
        }
        const row = await tx.splits.create({
          data: {
            user_id: userId,
            name: input.name,
            days: input.days as unknown as Prisma.InputJsonValue,
            is_active: input.isActive ?? false,
          },
          select: splitSelect,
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
        if (input.isActive) {
          await tx.splits.updateMany({
            where: { user_id: userId, is_active: true, id: { not: id } },
            data: { is_active: false },
          });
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
          },
          select: splitSelect,
        });
        return toSplit(row);
      });
    } catch (error) {
      this.rethrowDuplicateName(error);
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

  async remove(id: string): Promise<void> {
    await this.prisma.splits.delete({ where: { id } });
  }
}
