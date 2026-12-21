import { randomUUID } from 'node:crypto';
import {
  AuthenticationStorage,
  type RefreshTokenRecord,
  type RefreshTokenStore,
} from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { PrismaRefreshTokenStore } from '../../../src/auth/prisma-refresh-token.store.js';
import { PrismaService } from '../../../src/prisma/prisma.service.js';

const prefix = `store-contract-${Date.now()}`;

class ContractRefreshTokenStore implements RefreshTokenStore {
  private readonly usersByExternal = new Map<string, string>();
  private readonly externalByUser = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: PrismaRefreshTokenStore,
  ) {}

  private async internalUserId(external: string): Promise<string> {
    const existing = this.usersByExternal.get(external);
    if (existing) {
      return existing;
    }

    const id = randomUUID();
    await this.prisma.users.upsert({
      where: { id },
      create: {
        id,
        email: `${prefix}-${id}@example.com`,
        password_hash: 'contract-test',
        display_name: 'Contract Test',
      },
      update: {},
    });
    this.usersByExternal.set(external, id);
    this.externalByUser.set(id, external);
    return id;
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const record = await this.store.getRefreshToken(id);
    if (!record) {
      return undefined;
    }
    return {
      ...record,
      userId: this.externalByUser.get(record.userId) ?? record.userId,
    };
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    const userId = await this.internalUserId(record.userId);
    await this.store.saveRefreshToken({ ...record, userId });
  }

  markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    return this.store.markRefreshTokenUsed(id, at);
  }

  revokeRefreshTokenFamily(familyId: string): Promise<void> {
    return this.store.revokeRefreshTokenFamily(familyId);
  }

  isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return this.store.isRefreshTokenFamilyRevoked(familyId);
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const internal = this.usersByExternal.get(userId) ?? userId;
    await this.store.revokeUserRefreshTokens(internal);
  }
}

const prisma = new PrismaService();

const cases = authenticationStoreContract(
  () => {
    const storage = new AuthenticationStorage();
    return {
      refreshTokens: new ContractRefreshTokenStore(
        prisma,
        new PrismaRefreshTokenStore(prisma, storage),
      ),
    };
  },
  { contracts: ['refreshTokens'], concurrent: true },
);

describe('PrismaRefreshTokenStore', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await prisma.$disconnect();
  });

  for (const testCase of cases) {
    it(testCase.name, () => testCase.run());
  }
});
