import { Injectable, NotFoundException } from '@nestjs/common';
import { LIBRARY_PAGE_SIZE, LibraryRepository } from './library.repository.js';
import type { ListLibraryExercisesQuery } from './library.schemas.js';
import type {
  LibraryExerciseDetail,
  PaginatedLibraryExercises,
} from './library.types.js';

@Injectable()
export class LibraryService {
  constructor(private readonly library: LibraryRepository) {}

  async list(
    query: ListLibraryExercisesQuery,
  ): Promise<PaginatedLibraryExercises> {
    const { data, total } = await this.library.list(query);
    return {
      data,
      page: query.page,
      limit: LIBRARY_PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / LIBRARY_PAGE_SIZE)),
    };
  }

  async get(id: string): Promise<LibraryExerciseDetail> {
    const exercise = await this.library.findById(id);
    if (!exercise) {
      throw new NotFoundException('Library exercise not found');
    }
    return exercise;
  }
}
