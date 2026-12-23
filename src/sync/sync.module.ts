import { Global, Module } from '@nestjs/common';
import { SyncChangesRepository } from './sync-changes.repository.js';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';

@Global()
@Module({
  controllers: [SyncController],
  providers: [SyncService, SyncChangesRepository],
  exports: [SyncChangesRepository],
})
export class SyncModule {}
