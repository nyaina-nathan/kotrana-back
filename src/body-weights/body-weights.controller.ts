import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../auth/auth.types.js';
import {
  createBodyWeightSchema,
  listBodyWeightsQuerySchema,
  type CreateBodyWeightRequest,
  type ListBodyWeightsQuery,
} from './body-weights.schemas.js';
import { BodyWeightsService } from './body-weights.service.js';
import type { BodyWeight } from './body-weights.types.js';

@Controller('body-weights')
export class BodyWeightsController {
  constructor(private readonly bodyWeights: BodyWeightsService) {}

  @Get()
  async list(
    @Query({ schema: listBodyWeightsQuerySchema }) query: ListBodyWeightsQuery,
    @CurrentUser() user: User,
  ): Promise<{ data: BodyWeight[] }> {
    return { data: await this.bodyWeights.list(user.id, query) };
  }

  @Post()
  create(
    @Body({ schema: createBodyWeightSchema }) body: CreateBodyWeightRequest,
    @CurrentUser() user: User,
  ): Promise<BodyWeight> {
    return this.bodyWeights.create(user.id, body);
  }
}
