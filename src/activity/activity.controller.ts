import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../auth/auth.types.js';
import { activityQuerySchema, type ActivityQuery } from './activity.schemas.js';
import { ActivityService } from './activity.service.js';
import type { Activity } from './activity.types.js';

@Controller('activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get()
  getActivity(
    @Query({ schema: activityQuerySchema }) query: ActivityQuery,
    @CurrentUser() user: User,
  ): Promise<Activity> {
    return this.activity.getActivity(user.id, query);
  }
}
