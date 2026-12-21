import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../auth/auth.types.js';
import { resourceIdPipe } from '../common/resource-id.pipe.js';
import {
  createSetSchema,
  updateSetSchema,
  type CreateSetRequest,
  type UpdateSetRequest,
} from './sets.schemas.js';
import { SetsService } from './sets.service.js';
import type { WorkoutSet } from './workouts.types.js';

@Controller()
export class SetsController {
  constructor(private readonly sets: SetsService) {}

  @Post('workouts/:id/sets')
  create(
    @Param('id', resourceIdPipe) workoutId: string,
    @Body({ schema: createSetSchema }) body: CreateSetRequest,
    @CurrentUser() user: User,
  ): Promise<WorkoutSet> {
    return this.sets.create(user.id, workoutId, body);
  }

  @Patch('sets/:id')
  update(
    @Param('id', resourceIdPipe) id: string,
    @Body({ schema: updateSetSchema }) body: UpdateSetRequest,
    @CurrentUser() user: User,
  ): Promise<WorkoutSet> {
    return this.sets.update(user.id, id, body);
  }

  @Delete('sets/:id')
  @HttpCode(204)
  remove(
    @Param('id', resourceIdPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<void> {
    return this.sets.remove(user.id, id);
  }
}
