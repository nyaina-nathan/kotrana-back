import { Controller, Get, Param, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../auth/auth.types.js';
import { resourceIdPipe } from '../common/resource-id.pipe.js';
import {
  exerciseProgressQuerySchema,
  lastPerformanceQuerySchema,
  type ExerciseProgressQuery,
  type LastPerformanceQuery,
} from './progress.schemas.js';
import { ProgressService } from './progress.service.js';
import type { LastResult, Progress } from './progress.types.js';

@Controller('exercises')
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get(':id/last')
  getLast(
    @Param('id', resourceIdPipe) id: string,
    @Query({ schema: lastPerformanceQuerySchema })
    query: LastPerformanceQuery,
    @CurrentUser() user: User,
  ): Promise<LastResult> {
    return this.progress.getLast(user.id, id, query);
  }

  @Get(':id/progress')
  getProgress(
    @Param('id', resourceIdPipe) id: string,
    @Query({ schema: exerciseProgressQuerySchema })
    query: ExerciseProgressQuery,
    @CurrentUser() user: User,
  ): Promise<Progress> {
    return this.progress.getProgress(user.id, id, query);
  }
}
