import { Module } from '@nestjs/common';
import { SetsController } from './sets.controller.js';
import { SetsRepository } from './sets.repository.js';
import { SetsService } from './sets.service.js';
import { WorkoutsController } from './workouts.controller.js';
import { WorkoutsRepository } from './workouts.repository.js';
import { WorkoutsService } from './workouts.service.js';

@Module({
  controllers: [WorkoutsController, SetsController],
  providers: [WorkoutsService, WorkoutsRepository, SetsService, SetsRepository],
})
export class WorkoutsModule {}
