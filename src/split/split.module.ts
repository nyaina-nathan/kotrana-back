import { Module } from '@nestjs/common';
import { SplitController } from './split.controller.js';
import { SplitRepository } from './split.repository.js';
import { SplitService } from './split.service.js';

@Module({
  controllers: [SplitController],
  providers: [SplitService, SplitRepository],
})
export class SplitModule {}
