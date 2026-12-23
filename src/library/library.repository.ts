import { Injectable } from '@nestjs/common';
import type { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { libraryImageUrl } from './library.images.js';
import type { ListLibraryExercisesQuery } from './library.schemas.js';
import type {
  LibraryExerciseDetail,
  LibraryExerciseSummary,
} from './library.types.js';

export const LIBRARY_PAGE_SIZE = 24;

const summarySelect = {
  id: true,
  name: true,
  primary_muscles: true,
  secondary_muscles: true,
  equipment: true,
  level: true,
  category: true,
  images: true,
} satisfies Prisma.library_exercisesSelect;

const detailSelect = {
  ...summarySelect,
  force: true,
  mechanic: true,
  instructions: true,
} satisfies Prisma.library_exercisesSelect;

type SummaryRow = Prisma.library_exercisesGetPayload<{
  select: typeof summarySelect;
}>;

type DetailRow = Prisma.library_exercisesGetPayload<{
  select: typeof detailSelect;
}>;

function toSummary(row: SummaryRow): LibraryExerciseSummary {
  return {
    id: row.id,
    name: row.name,
    imageUrl: libraryImageUrl(row.images),
    primaryMuscles: row.primary_muscles,
    secondaryMuscles: row.secondary_muscles,
    equipment: row.equipment,
    level: row.level,
    category: row.category,
  };
}

function toDetail(row: DetailRow): LibraryExerciseDetail {
  return {
    ...toSummary(row),
    force: row.force,
    mechanic: row.mechanic,
    instructions: row.instructions,
  };
}

@Injectable()
export class LibraryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    query: ListLibraryExercisesQuery,
  ): Promise<{ data: LibraryExerciseSummary[]; total: number }> {
    const where: Prisma.library_exercisesWhereInput = {
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {}),
      ...(query.muscle ? { primary_muscles: { has: query.muscle } } : {}),
      ...(query.equipment && query.equipment.length > 0
        ? { equipment: { in: query.equipment } }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.library_exercises.count({ where }),
      this.prisma.library_exercises.findMany({
        where,
        select: summarySelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * LIBRARY_PAGE_SIZE,
        take: LIBRARY_PAGE_SIZE,
      }),
    ]);

    return { data: rows.map(toSummary), total };
  }

  async findById(id: string): Promise<LibraryExerciseDetail | null> {
    const row = await this.prisma.library_exercises.findUnique({
      where: { id },
      select: detailSelect,
    });
    return row ? toDetail(row) : null;
  }
}
