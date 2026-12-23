import { Module } from '@nestjs/common';
import { BodyWeightsController } from './body-weights.controller.js';
import { BodyWeightsRepository } from './body-weights.repository.js';
import { BodyWeightsService } from './body-weights.service.js';

@Module({
  controllers: [BodyWeightsController],
  providers: [BodyWeightsService, BodyWeightsRepository],
})
export class BodyWeightsModule {}
