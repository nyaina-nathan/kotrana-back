import { Injectable } from '@nestjs/common';
import type { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SyncEntity, SyncOp } from './sync.types.js';

export interface SyncChangeEntry {
  userId: string | null;
  entity: SyncEntity;
  entityId: string;
  op: SyncOp;
}

export interface SyncChangeRow {
  seq: bigint;
  user_id: string | null;
  entity: string;
  entity_id: string;
  op: string;
  created_at: Date;
}

@Injectable()
export class SyncChangesRepository {
  constructor(private readonly prisma: PrismaService) {}

  append(
    tx: Prisma.TransactionClient,
    entry: SyncChangeEntry,
  ): Promise<unknown> {
    return tx.sync_changes.create({
      data: {
        user_id: entry.userId,
        entity: entry.entity,
        entity_id: entry.entityId,
        op: entry.op,
      },
    });
  }

  listSince(
    userId: string,
    cursor: number,
    limit: number,
  ): Promise<SyncChangeRow[]> {
    return this.prisma.sync_changes.findMany({
      where: {
        seq: { gt: BigInt(cursor) },
        OR: [{ user_id: userId }, { user_id: null }],
      },
      orderBy: { seq: 'asc' },
      take: limit + 1,
    });
  }
}
