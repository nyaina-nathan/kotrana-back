import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../auth/auth.types.js';
import { resourceIdPipe } from '../common/resource-id.pipe.js';
import {
  createWorkoutSchema,
  finishWorkoutSchema,
  listWorkoutsQuerySchema,
  updateWorkoutSchema,
  type CreateWorkoutRequest,
  type FinishWorkoutRequest,
  type ListWorkoutsQuery,
  type UpdateWorkoutRequest,
} from './workouts.schemas.js';
import { WorkoutsService } from './workouts.service.js';
import type {
  FinishResult,
  PaginatedWorkouts,
  Workout,
  WorkoutDetail,
} from './workouts.types.js';

@Controller('workouts')
export class WorkoutsController {
  constructor(private readonly workouts: WorkoutsService) {}

  @Post()
  create(
    @Body({ schema: createWorkoutSchema.optional() })
    body: CreateWorkoutRequest | undefined,
    @CurrentUser() user: User,
  ): Promise<Workout> {
    return this.workouts.create(user.id, body);
  }

  @Get()
  list(
    @Query({ schema: listWorkoutsQuerySchema }) query: ListWorkoutsQuery,
    @CurrentUser() user: User,
  ): Promise<PaginatedWorkouts> {
    return this.workouts.list(user.id, query);
  }

  @Get(':id')
  get(
    @Param('id', resourceIdPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<WorkoutDetail> {
    return this.workouts.get(user.id, id);
  }

  @Patch(':id')
  update(
    @Param('id', resourceIdPipe) id: string,
    @Body({ schema: updateWorkoutSchema }) body: UpdateWorkoutRequest,
    @CurrentUser() user: User,
  ): Promise<Workout> {
    return this.workouts.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', resourceIdPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<void> {
    return this.workouts.remove(user.id, id);
  }

  @Post(':id/finish')
  @HttpCode(200)
  finish(
    @Param('id', resourceIdPipe) id: string,
    @Body({ schema: finishWorkoutSchema.optional() })
    body: FinishWorkoutRequest | undefined,
    @CurrentUser() user: User,
  ): Promise<FinishResult> {
    return this.workouts.finish(user.id, id, body);
  }
}
