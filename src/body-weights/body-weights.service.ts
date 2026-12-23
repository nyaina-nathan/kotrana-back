import { Injectable } from '@nestjs/common';
import { formatUtcDate } from './body-weights.dates.js';
import { BodyWeightsRepository } from './body-weights.repository.js';
import type {
  CreateBodyWeightRequest,
  ListBodyWeightsQuery,
} from './body-weights.schemas.js';
import type { BodyWeight } from './body-weights.types.js';

function roundKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

@Injectable()
export class BodyWeightsService {
  constructor(private readonly bodyWeights: BodyWeightsRepository) {}

  list(userId: string, query: ListBodyWeightsQuery): Promise<BodyWeight[]> {
    return this.bodyWeights.list(userId, query);
  }

  create(userId: string, input: CreateBodyWeightRequest): Promise<BodyWeight> {
    return this.bodyWeights.create(userId, {
      weightKg: roundKg(input.weightKg),
      measuredOn: input.measuredOn ?? formatUtcDate(new Date()),
    });
  }
}
