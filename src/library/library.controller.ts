import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  listLibraryExercisesQuerySchema,
  type ListLibraryExercisesQuery,
} from './library.schemas.js';
import { LibraryService } from './library.service.js';
import type {
  LibraryExerciseDetail,
  PaginatedLibraryExercises,
} from './library.types.js';

@Controller('library/exercises')
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get()
  list(
    @Query({ schema: listLibraryExercisesQuerySchema })
    query: ListLibraryExercisesQuery,
  ): Promise<PaginatedLibraryExercises> {
    return this.library.list(query);
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<LibraryExerciseDetail> {
    return this.library.get(id);
  }
}
