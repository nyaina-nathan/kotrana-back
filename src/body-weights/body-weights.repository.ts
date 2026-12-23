import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatUtcDate, toUtcDate } from './body-weights.dates.js';
import type { BodyWeight } from './body-weights.types.js';

export interface BodyWeightFilters {
  from?: string;
  to?: string;
}

export interface CreateBodyWeightRecord {
  weightKg: number;
  measuredOn: string;
}

@Injectable()
export class BodyWeightsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    filters: BodyWeightFilters = {},
  ): Promise<BodyWeight[]> {
    const rows = await this.prisma.body_weights.findMany({
      where: {
        user_id: userId,
        ...(filters.from || filters.to
          ? {
              measured_on: {
                ...(filters.from ? { gte: toUtcDate(filters.from) } : {}),
                ...(filters.to ? { lte: toUtcDate(filters.to) } : {}),
              },
            }
          : {}),
      },
      orderBy: [
        { measured_on: 'desc' },
        { created_at: 'desc' },
        { id: 'desc' },
      ],
      select: {
        id: true,
        weight_kg: true,
        measured_on: true,
        created_at: true,
      },
    });

    return rows.map((row) => ({
      id: row.id,
      weightKg: row.weight_kg.toNumber(),
      measuredOn: formatUtcDate(row.measured_on),
      createdAt: row.created_at.toISOString(),
    }));
  }

  async create(
    userId: string,
    input: CreateBodyWeightRecord,
  ): Promise<BodyWeight> {
    const row = await this.prisma.body_weights.create({
      data: {
        user_id: userId,
        weight_kg: input.weightKg,
        measured_on: toUtcDate(input.measuredOn),
      },
      select: {
        id: true,
        weight_kg: true,
        measured_on: true,
        created_at: true,
      },
    });

    return {
      id: row.id,
      weightKg: row.weight_kg.toNumber(),
      measuredOn: formatUtcDate(row.measured_on),
      createdAt: row.created_at.toISOString(),
    };
  }
}
