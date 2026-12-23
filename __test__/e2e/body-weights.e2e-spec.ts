import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  createTestApp,
  signUpAndIn,
  uniquePrefix,
  type TestAgent,
  type TestApp,
} from './support.js';

describe('Body weights (e2e)', () => {
  let context: TestApp;
  let sequence = 0;
  const prefix = uniquePrefix('body-weights-e2e');
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  async function newUser(): Promise<TestAgent> {
    return signUpAndIn(context.app, nextEmail());
  }

  beforeAll(async () => {
    context = await createTestApp();
  });

  afterAll(async () => {
    await context.prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await context.app.close();
  });

  it('requires authentication', async () => {
    const server = context.app.getHttpServer();
    expect((await request(server).get('/api/body-weights')).status).toBe(401);
    expect(
      (await request(server).post('/api/body-weights').send({ weightKg: 72.4 }))
        .status,
    ).toBe(401);
  });

  it('appends readings, defaults the date to today, and lists newest first', async () => {
    const user = await newUser();
    const today = new Date().toISOString().slice(0, 10);

    const older = await user
      .post('/api/body-weights')
      .send({ weightKg: 70, measuredOn: '2026-01-01' });
    expect(older.status).toBe(201);
    expect(older.body).toEqual({
      id: expect.any(String),
      weightKg: 70,
      measuredOn: '2026-01-01',
      createdAt: expect.any(String),
    });

    const newer = await user
      .post('/api/body-weights')
      .send({ weightKg: 72.5, measuredOn: '2026-01-03' });
    expect(newer.status).toBe(201);

    const backdated = await user
      .post('/api/body-weights')
      .send({ weightKg: 71, measuredOn: '2026-01-02' });
    expect(backdated.status).toBe(201);

    const todayEntry = await user
      .post('/api/body-weights')
      .send({ weightKg: 72.4 });
    expect(todayEntry.status).toBe(201);
    expect(todayEntry.body.measuredOn).toBe(today);

    const list = await user.get('/api/body-weights');
    expect(list.status).toBe(200);
    expect(
      list.body.data.map((entry: { measuredOn: string }) => entry.measuredOn),
    ).toEqual([today, '2026-01-03', '2026-01-02', '2026-01-01']);

    const filtered = await user
      .get('/api/body-weights')
      .query({ from: '2026-01-02', to: '2026-01-03' });
    expect(filtered.status).toBe(200);
    expect(
      filtered.body.data.map(
        (entry: { measuredOn: string }) => entry.measuredOn,
      ),
    ).toEqual(['2026-01-03', '2026-01-02']);
  });

  it('allows several readings on the same day and rounds to three decimals', async () => {
    const user = await newUser();
    const first = await user
      .post('/api/body-weights')
      .send({ weightKg: 80.1234, measuredOn: '2026-02-03' });
    const second = await user
      .post('/api/body-weights')
      .send({ weightKg: 80.5, measuredOn: '2026-02-03' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.weightKg).toBe(80.123);
    expect(second.body.weightKg).toBe(80.5);

    const list = await user.get('/api/body-weights');
    expect(list.body.data).toHaveLength(2);
    expect(list.body.data[0].id).toBe(second.body.id);
    expect(list.body.data[1].id).toBe(first.body.id);
  });

  it('keeps each user history private', async () => {
    const alice = await newUser();
    const bob = await newUser();

    const aliceEntry = await alice
      .post('/api/body-weights')
      .send({ weightKg: 65, measuredOn: '2026-03-01' });
    await bob.post('/api/body-weights').send({ weightKg: 90 });

    const aliceList = await alice.get('/api/body-weights');
    expect(aliceList.body.data).toHaveLength(1);
    expect(aliceList.body.data[0].id).toBe(aliceEntry.body.id);

    const bobList = await bob.get('/api/body-weights');
    expect(bobList.body.data).toHaveLength(1);
    expect(bobList.body.data[0].weightKg).toBe(90);
  });

  it('rejects invalid weights, dates, and ranges', async () => {
    const user = await newUser();

    for (const weightKg of [0, -1, 1000, '72.4']) {
      const response = await user
        .post('/api/body-weights')
        .send({ weightKg, measuredOn: '2026-01-01' });
      expect(response.status).toBe(400);
    }

    for (const measuredOn of [
      'not-a-date',
      '2026-1-1',
      '2026-02-31',
      '2026-01-01T00:00:00Z',
    ]) {
      const response = await user
        .post('/api/body-weights')
        .send({ weightKg: 72.4, measuredOn });
      expect(response.status).toBe(400);
    }

    const reversed = await user
      .get('/api/body-weights')
      .query({ from: '2026-01-03', to: '2026-01-01' });
    expect(reversed.status).toBe(400);
  });

  it('syncs body weights idempotently and refuses mutations', async () => {
    const owner = await newUser();
    const other = await newUser();
    const id = randomUUID();
    const change = {
      entity: 'bodyWeight',
      id,
      op: 'upsert',
      data: {
        weightKg: 80.1234,
        measuredOn: '2026-02-03',
        createdAt: '2026-02-03T08:00:00.000Z',
      },
    };

    const created = await owner
      .post('/api/sync')
      .send({ cursor: 0, changes: [change] });
    expect(created.status).toBe(200);
    expect(created.body.rejected).toEqual([]);
    expect(created.body.accepted).toEqual([{ entity: 'bodyWeight', id }]);
    expect(created.body.changes).toEqual([
      {
        seq: expect.any(Number),
        entity: 'bodyWeight',
        id,
        op: 'upsert',
        data: {
          weightKg: 80.123,
          measuredOn: '2026-02-03',
          createdAt: '2026-02-03T08:00:00.000Z',
        },
      },
    ]);
    const cursor = created.body.cursor as number;

    const retried = await owner
      .post('/api/sync')
      .send({ cursor, changes: [change] });
    expect(retried.status).toBe(200);
    expect(retried.body.rejected).toEqual([]);
    expect(retried.body.changes).toEqual([]);
    expect(retried.body.cursor).toBe(cursor);

    const changed = await owner.post('/api/sync').send({
      cursor,
      changes: [{ ...change, data: { ...change.data, weightKg: 81 } }],
    });
    expect(changed.body.rejected).toEqual([
      expect.objectContaining({ entity: 'bodyWeight', id, code: 'conflict' }),
    ]);

    const deleted = await owner.post('/api/sync').send({
      cursor,
      changes: [{ entity: 'bodyWeight', id, op: 'delete' }],
    });
    expect(deleted.body.rejected).toEqual([
      expect.objectContaining({
        entity: 'bodyWeight',
        id,
        code: 'unsupported_operation',
      }),
    ]);

    const stolen = await other
      .post('/api/sync')
      .send({ cursor: 0, changes: [change] });
    expect(stolen.body.rejected).toEqual([
      expect.objectContaining({ entity: 'bodyWeight', id, code: 'forbidden' }),
    ]);
    expect(stolen.body.changes).toEqual([]);

    const list = await owner.get('/api/body-weights');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      id,
      weightKg: 80.123,
      measuredOn: '2026-02-03',
      createdAt: '2026-02-03T08:00:00.000Z',
    });
  });
});
