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
  createExerciseSchema,
  listExercisesQuerySchema,
  updateExerciseSchema,
  type CreateExerciseRequest,
  type ListExercisesQuery,
  type UpdateExerciseRequest,
} from './exercises.schemas.js';
import { ExercisesService } from './exercises.service.js';
import type { Exercise } from './exercises.types.js';

@Controller('exercises')
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  @Get()
  list(
    @Query({ schema: listExercisesQuerySchema }) query: ListExercisesQuery,
    @CurrentUser() user: User,
  ): Promise<{ data: Exercise[] }> {
    return this.exercises.list(user.id, query);
  }

  @Post()
  create(
    @Body({ schema: createExerciseSchema }) body: CreateExerciseRequest,
    @CurrentUser() user: User,
  ): Promise<Exercise> {
    return this.exercises.create(user.id, body);
  }

  @Patch(':id')
  rename(
    @Param('id', resourceIdPipe) id: string,
    @Body({ schema: updateExerciseSchema }) body: UpdateExerciseRequest,
    @CurrentUser() user: User,
  ): Promise<Exercise> {
    return this.exercises.rename(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  archive(
    @Param('id', resourceIdPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<void> {
    return this.exercises.archive(user.id, id);
  }
}
