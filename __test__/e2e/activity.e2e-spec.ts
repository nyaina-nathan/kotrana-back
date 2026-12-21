import request from 'supertest';
import {
  createTestApp,
  signUpAndIn,
  uniquePrefix,
  type TestAgent,
  type TestApp,
} from './support.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(value: string, days: number): string {
  return utcDate(
    new Date(new Date(`${value}T00:00:00Z`).getTime() + days * DAY_MS),
  );
}

async function createWorkout(
  agent: TestAgent,
  performedAt: string,
  finish = true,
): Promise<{ id: string }> {
  const created = await agent.post('/api/workouts').send({ performedAt });
  if (finish) {
    await agent.post(`/api/workouts/${created.body.id}/finish`);
  }
  return created.body;
}

describe('Activity (e2e)', () => {
  let context: TestApp;
  let otherAgent: TestAgent;
  let sequence = 0;
  const prefix = uniquePrefix('activity-e2e');
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  beforeAll(async () => {
    context = await createTestApp();
    otherAgent = await signUpAndIn(context.app, nextEmail());
  });

  afterAll(async () => {
    await context.prisma.workouts.deleteMany({
      where: { users: { is: { email: { startsWith: prefix } } } },
    });
    await context.prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await context.app.close();
  });

  it('requires authentication', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/activity',
    );
    expect(response.status).toBe(401);
  });

  it('returns zero-filled daily counts of finished own workouts', async () => {
    const user = await signUpAndIn(context.app, nextEmail());

    await createWorkout(user, '2026-03-01T10:00:00Z');
    await createWorkout(user, '2026-03-01T18:00:00Z');
    await createWorkout(user, '2026-03-02T23:59:59Z');
    await createWorkout(user, '2026-03-03T12:00:00Z', false);
    await createWorkout(user, '2026-03-05T00:00:00Z');
    await createWorkout(otherAgent, '2026-03-01T12:00:00Z');

    const response = await user
      .get('/api/activity')
      .query({ from: '2026-03-01', to: '2026-03-04' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [
        { date: '2026-03-01', count: 2 },
        { date: '2026-03-02', count: 1 },
        { date: '2026-03-03', count: 0 },
        { date: '2026-03-04', count: 0 },
      ],
    });
  });

  it('defaults to the last 30 days ending today when omitted', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const today = utcDate(new Date());
    await createWorkout(user, new Date().toISOString());

    const response = await user.get('/api/activity');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(30);
    expect(response.body.data[0]).toEqual({
      date: addDays(today, -29),
      count: 0,
    });
    expect(response.body.data[29]).toEqual({ date: today, count: 1 });
  });

  it('resolves one-sided ranges against today or the given bound', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const today = utcDate(new Date());

    const fromOnly = await user
      .get('/api/activity')
      .query({ from: addDays(today, -5) });
    expect(fromOnly.status).toBe(200);
    expect(fromOnly.body.data).toHaveLength(6);
    expect(fromOnly.body.data[0].date).toBe(addDays(today, -5));
    expect(fromOnly.body.data[5]).toEqual({ date: today, count: 0 });

    const to = addDays(today, -10);
    const toOnly = await user.get('/api/activity').query({ to });
    expect(toOnly.status).toBe(200);
    expect(toOnly.body.data).toHaveLength(30);
    expect(toOnly.body.data[0].date).toBe(addDays(to, -29));
    expect(toOnly.body.data[29]).toEqual({ date: to, count: 0 });
  });

  it('rejects invalid dates and reversed ranges', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const today = utcDate(new Date());

    expect(
      (await user.get('/api/activity').query({ from: 'not-a-date' })).status,
    ).toBe(400);
    expect(
      (await user.get('/api/activity').query({ from: '2026-03-01T00:00:00Z' }))
        .status,
    ).toBe(400);
    expect(
      (
        await user
          .get('/api/activity')
          .query({ from: '2026-03-10', to: '2026-03-01' })
      ).status,
    ).toBe(400);
    expect(
      (await user.get('/api/activity').query({ from: addDays(today, 1) }))
        .status,
    ).toBe(400);
  });
});
