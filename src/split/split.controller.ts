import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { Response } from 'express';
import type { User } from '../auth/auth.types.js';
import { resourceIdPipe } from '../common/resource-id.pipe.js';
import {
  createSplitSchema,
  updateSplitSchema,
  type CreateSplitRequest,
  type UpdateSplitRequest,
} from './split.schemas.js';
import { SplitService } from './split.service.js';
import type { Split } from './split.types.js';

@Controller('splits')
export class SplitController {
  constructor(private readonly splits: SplitService) {}

  @Get()
  async list(@CurrentUser() user: User): Promise<{ data: Split[] }> {
    return { data: await this.splits.list(user.id) };
  }

  @Get('active')
  async findActive(
    @CurrentUser() user: User,
    @Res() response: Response,
  ): Promise<void> {
    response.json(await this.splits.findActive(user.id));
  }

  @Post()
  create(
    @Body({ schema: createSplitSchema }) body: CreateSplitRequest,
    @CurrentUser() user: User,
  ): Promise<Split> {
    return this.splits.create(user.id, body);
  }

  @Patch(':id')
  update(
    @Param('id', resourceIdPipe) id: string,
    @Body({ schema: updateSplitSchema }) body: UpdateSplitRequest,
    @CurrentUser() user: User,
  ): Promise<Split> {
    return this.splits.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', resourceIdPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<void> {
    return this.splits.remove(user.id, id);
  }
}
