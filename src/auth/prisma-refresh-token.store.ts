import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type RefreshTokenRecord,
  type RefreshTokenStore,
} from '@nestjs/authentication';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class PrismaRefreshTokenStore implements RefreshTokenStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ refreshTokens: this });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.prisma.refresh_tokens.findUnique({
      where: { token_hash: id },
    });
    if (!row) {
      return undefined;
    }

    return {
      id: row.token_hash,
      familyId: row.family_id,
      userId: row.user_id,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      familyExpiresAt: row.family_expires_at,
      ...(row.used_at ? { usedAt: row.used_at } : {}),
      ...(row.claims !== null
        ? { claims: row.claims as Record<string, unknown> }
        : {}),
    };
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.prisma.refresh_tokens.create({
      data: {
        token_hash: record.id,
        user_id: record.userId,
        family_id: record.familyId,
        expires_at: record.expiresAt,
        family_expires_at: record.familyExpiresAt,
        created_at: record.createdAt,
        ...(record.usedAt ? { used_at: record.usedAt } : {}),
        ...(record.claims
          ? { claims: record.claims as Prisma.InputJsonValue }
          : {}),
      },
    });

    // Lock expired rows in id order before deleting them, so concurrent
    // rotations and revocations cannot deadlock with this cleanup.
    await this.prisma.$executeRaw`
      DELETE FROM refresh_tokens
      WHERE id IN (
        SELECT id FROM refresh_tokens
        WHERE family_expires_at <= ${record.createdAt}
        ORDER BY id
        FOR UPDATE
      )
    `;
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    const result = await this.prisma.refresh_tokens.updateMany({
      where: { token_hash: id, used_at: null },
      data: { used_at: at },
    });
    return result.count === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
      WHERE id IN (
        SELECT id FROM refresh_tokens
        WHERE family_id = ${familyId}
        ORDER BY id
        FOR UPDATE
      )
    `;
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const row = await this.prisma.refresh_tokens.findFirst({
      where: { family_id: familyId, revoked_at: { not: null } },
      select: { id: true },
    });
    return row !== null;
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
      WHERE id IN (
        SELECT id FROM refresh_tokens
        WHERE user_id = ${userId}::uuid
        ORDER BY id
        FOR UPDATE
      )
    `;
  }
}
