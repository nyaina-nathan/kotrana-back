import { Global, Module } from '@nestjs/common';
import { SyncChangesRepository } from './sync-changes.repository.js';

@Global()
@Module({
  providers: [SyncChangesRepository],
  exports: [SyncChangesRepository],
})
export class SyncModule {}
