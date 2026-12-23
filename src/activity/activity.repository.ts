import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export interface ActivityRangeFilter {
  start: Date;
  endExclusive: Date;
}

@Injectable()
export class ActivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async countFinishedByDay(
    userId: string,
    range: ActivityRangeFilter,
  ): Promise<Map<string, number>> {
    const workouts = await this.prisma.workouts.findMany({
      where: {
        user_id: userId,
        deleted_at: null,
        finished_at: { not: null },
        performed_at: { gte: range.start, lt: range.endExclusive },
      },
      select: { performed_at: true },
    });

    const counts = new Map<string, number>();
    for (const workout of workouts) {
      const day = workout.performed_at.toISOString().slice(0, 10);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return counts;
  }
}
