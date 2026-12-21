import { BadRequestException, Injectable } from '@nestjs/common';
import {
  addUtcDays,
  listUtcDays,
  resolveActivityRange,
  toUtcDate,
} from './activity.dates.js';
import { ActivityRepository } from './activity.repository.js';
import type { ActivityQuery } from './activity.schemas.js';
import type { Activity, ActivityDay } from './activity.types.js';

@Injectable()
export class ActivityService {
  constructor(private readonly activity: ActivityRepository) {}

  async getActivity(userId: string, query: ActivityQuery): Promise<Activity> {
    const { from, to } = resolveActivityRange(query);
    if (from > to) {
      throw new BadRequestException('from must be on or before to');
    }

    const counts = await this.activity.countFinishedByDay(userId, {
      start: toUtcDate(from),
      endExclusive: toUtcDate(addUtcDays(to, 1)),
    });

    const data: ActivityDay[] = listUtcDays(from, to).map((date) => ({
      date,
      count: counts.get(date) ?? 0,
    }));
    return { data };
  }
}
