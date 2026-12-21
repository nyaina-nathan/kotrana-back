import request from 'supertest';
import {
  createTestApp,
  signUpAndIn,
  uniquePrefix,
  type TestAgent,
  type TestApp,
} from './support.js';

const days = {
  monday: 'push',
  tuesday: 'pull',
  wednesday: 'rest',
  thursday: 'legs',
  friday: 'arms',
  saturday: 'cardio',
  sunday: 'rest',
};

describe('Splits (e2e)', () => {
  let context: TestApp;
  let otherAgent: TestAgent;
  let sequence = 0;
  const prefix = uniquePrefix('splits-e2e');
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  beforeAll(async () => {
    context = await createTestApp();
    otherAgent = await signUpAndIn(context.app, nextEmail());
  });

  afterAll(async () => {
    await context.prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await context.app.close();
  });

  it('requires authentication', async () => {
    const server = context.app.getHttpServer();
    const list = await request(server).get('/api/splits');
    const active = await request(server).get('/api/splits/active');
    const create = await request(server).post('/api/splits').send({ days });
    expect(list.status).toBe(401);
    expect(active.status).toBe(401);
    expect(create.status).toBe(401);
  });

  it('returns no active split before one is set', async () => {
    const user = await signUpAndIn(context.app, nextEmail());

    const list = await user.get('/api/splits');
    const active = await user.get('/api/splits/active');
    expect(list.status).toBe(200);
    expect(list.body).toEqual({ data: [] });
    expect(active.status).toBe(200);
    expect(active.body).toBeNull();
  });

  it('creates inactive splits by default and updates days', async () => {
    const user = await signUpAndIn(context.app, nextEmail());

    const created = await user.post('/api/splits').send({ days });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ days, isActive: false });
    expect(created.body.id).toEqual(expect.any(String));

    const active = await user.get('/api/splits/active');
    expect(active.body).toBeNull();

    const updatedDays = { ...days, wednesday: 'mobility' };
    const updated = await user
      .patch(`/api/splits/${created.body.id}`)
      .send({ days: updatedDays });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ days: updatedDays, isActive: false });

    const list = await user.get('/api/splits');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      id: created.body.id,
      days: updatedDays,
    });
  });

  it('keeps at most one active split per user', async () => {
    const user = await signUpAndIn(context.app, nextEmail());

    const first = await user
      .post('/api/splits')
      .send({ days, isActive: true });
    expect(first.status).toBe(201);
    expect(first.body.isActive).toBe(true);

    const second = await user.post('/api/splits').send({ days });
    expect(second.body.isActive).toBe(false);

    const activated = await user
      .patch(`/api/splits/${second.body.id}`)
      .send({ isActive: true });
    expect(activated.status).toBe(200);
    expect(activated.body.isActive).toBe(true);

    const active = await user.get('/api/splits/active');
    expect(active.body.id).toBe(second.body.id);

    const list = await user.get('/api/splits');
    const activeIds = list.body.data
      .filter((split: { isActive: boolean }) => split.isActive)
      .map((split: { id: string }) => split.id);
    expect(activeIds).toEqual([second.body.id]);

    const third = await user
      .post('/api/splits')
      .send({ days, isActive: true });
    expect(third.status).toBe(201);
    const activeAfterCreate = await user.get('/api/splits/active');
    expect(activeAfterCreate.body.id).toBe(third.body.id);

    const deactivated = await user
      .patch(`/api/splits/${third.body.id}`)
      .send({ isActive: false });
    expect(deactivated.body.isActive).toBe(false);
    const noneActive = await user.get('/api/splits/active');
    expect(noneActive.body).toBeNull();
  });

  it('trims day labels and validates the full week', async () => {
    const user = await signUpAndIn(context.app, nextEmail());

    const trimmed = await user.post('/api/splits').send({
      days: { ...days, monday: '  push  ' },
    });
    expect(trimmed.status).toBe(201);
    expect(trimmed.body.days.monday).toBe('push');

    const missingDay = await user.post('/api/splits').send({
      days: {
        monday: 'push',
        tuesday: 'pull',
        wednesday: 'rest',
        thursday: 'legs',
        friday: 'arms',
        saturday: 'cardio',
      },
    });
    expect(missingDay.status).toBe(400);

    const emptyDay = await user
      .post('/api/splits')
      .send({ days: { ...days, sunday: '   ' } });
    expect(emptyDay.status).toBe(400);

    const emptyPatch = await user
      .patch(`/api/splits/${trimmed.body.id}`)
      .send({});
    expect(emptyPatch.status).toBe(400);
  });

  it('deletes own splits and hides other users splits', async () => {
    const user = await signUpAndIn(context.app, nextEmail());

    const own = await user.post('/api/splits').send({ days });
    const foreign = await otherAgent.post('/api/splits').send({ days });

    const patchForeign = await user
      .patch(`/api/splits/${foreign.body.id}`)
      .send({ isActive: true });
    const deleteForeign = await user.delete(`/api/splits/${foreign.body.id}`);
    expect(patchForeign.status).toBe(404);
    expect(deleteForeign.status).toBe(404);

    const foreignList = await otherAgent.get('/api/splits');
    expect(
      foreignList.body.data.some(
        (split: { id: string; isActive: boolean }) =>
          split.id === foreign.body.id && split.isActive === false,
      ),
    ).toBe(true);

    const remove = await user.delete(`/api/splits/${own.body.id}`);
    expect(remove.status).toBe(204);

    const list = await user.get('/api/splits');
    expect(list.body).toEqual({ data: [] });

    const removeAgain = await user.delete(`/api/splits/${own.body.id}`);
    expect(removeAgain.status).toBe(404);
  });
});
