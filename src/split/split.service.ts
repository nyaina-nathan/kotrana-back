import { Injectable, NotFoundException } from '@nestjs/common';
import { SplitRepository, type SplitRecord } from './split.repository.js';
import type {
  CreateSplitRequest,
  UpdateSplitRequest,
} from './split.schemas.js';
import type { Split } from './split.types.js';

@Injectable()
export class SplitService {
  constructor(private readonly splits: SplitRepository) {}

  list(userId: string): Promise<Split[]> {
    return this.splits.list(userId);
  }

  findActive(userId: string): Promise<Split | null> {
    return this.splits.findActive(userId);
  }

  create(userId: string, input: CreateSplitRequest): Promise<Split> {
    return this.splits.create(userId, input);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateSplitRequest,
  ): Promise<Split> {
    await this.findOwned(userId, id);
    return this.splits.update(id, userId, input);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.findOwned(userId, id);
    await this.splits.remove(id, userId);
  }

  private async findOwned(userId: string, id: string): Promise<SplitRecord> {
    const split = await this.splits.findById(id);
    if (!split || split.userId !== userId) {
      throw new NotFoundException('Split not found');
    }
    return split;
  }
}
