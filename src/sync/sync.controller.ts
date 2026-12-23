import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../auth/auth.types.js';
import { syncRequestSchema } from './sync.schemas.js';
import { SyncService } from './sync.service.js';
import type { SyncRequest, SyncResponse } from './sync.types.js';

@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post()
  @HttpCode(200)
  pull(
    @Body({ schema: syncRequestSchema }) body: SyncRequest,
    @CurrentUser() user: User,
  ): Promise<SyncResponse> {
    return this.sync.sync(user.id, body);
  }
}
