import { PrismaService } from '../../../src/prisma/prisma.service.js';

describe('PrismaService', () => {
  let prisma: PrismaService;

  beforeEach(() => {
    prisma = new PrismaService();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it('connects and disconnects with the Nest lifecycle', async () => {
    const connect = vi.spyOn(prisma, '$connect').mockResolvedValue(undefined);
    const disconnect = vi
      .spyOn(prisma, '$disconnect')
      .mockResolvedValue(undefined);

    await prisma.onModuleInit();
    expect(connect).toHaveBeenCalledOnce();

    await prisma.onModuleDestroy();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('throws when DATABASE_URL is missing', () => {
    const original = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      expect(() => new PrismaService()).toThrow('DATABASE_URL is not set');
    } finally {
      if (original !== undefined) {
        process.env.DATABASE_URL = original;
      }
    }
  });
});
