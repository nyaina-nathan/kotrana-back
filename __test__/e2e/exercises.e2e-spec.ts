import request from 'supertest';
import {
  createTestApp,
  signUpAndIn,
  uniquePrefix,
  type TestAgent,
  type TestApp,
} from './support.js';

describe('Exercises (e2e)', () => {
  let context: TestApp;
  let agent: TestAgent;
  let otherAgent: TestAgent;
  let sequence = 0;
  const prefix = uniquePrefix('exercises-e2e');
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;
  const nextName = (label: string) => `${label} ${prefix}-${++sequence}`;

  beforeAll(async () => {
    context = await createTestApp();
    agent = await signUpAndIn(context.app, nextEmail());
    otherAgent = await signUpAndIn(context.app, nextEmail());
  });

  afterAll(async () => {
    await context.prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await context.app.close();
  });

  it('requires authentication', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/exercises',
    );
    expect(response.status).toBe(401);
  });

  it('lists built-in exercises and filters by name', async () => {
    const all = await agent.get('/api/exercises');
    expect(all.status).toBe(200);
    expect(all.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Push-up',
          trackingType: 'reps',
          isCustom: false,
        }),
        expect.objectContaining({
          name: 'Plank',
          trackingType: 'duration',
          isCustom: false,
        }),
      ]),
    );

    const filtered = await agent
      .get('/api/exercises')
      .query({ search: 'PLANK' });
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.length).toBeGreaterThan(0);
    expect(
      filtered.body.data.every((exercise: { name: string }) =>
        exercise.name.toLowerCase().includes('plank'),
      ),
    ).toBe(true);
  });

  it('creates a custom exercise and rejects duplicate names', async () => {
    const name = nextName('Pike push-up');
    const created = await agent
      .post('/api/exercises')
      .send({ name: `  ${name}  `, trackingType: 'reps' });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      id: expect.any(String),
      name,
      trackingType: 'reps',
      isCustom: true,
    });

    const duplicate = await agent
      .post('/api/exercises')
      .send({ name: name.toUpperCase(), trackingType: 'duration' });
    expect(duplicate.status).toBe(409);
  });

  it('validates exercise input', async () => {
    const emptyName = await agent
      .post('/api/exercises')
      .send({ name: '   ', trackingType: 'reps' });
    expect(emptyName.status).toBe(400);

    const badType = await agent
      .post('/api/exercises')
      .send({ name: nextName('Bad type'), trackingType: 'weight' });
    expect(badType.status).toBe(400);
  });

  it('renames and archives only the owner’s custom exercises', async () => {
    const name = nextName('Renamable');
    const created = await agent
      .post('/api/exercises')
      .send({ name, trackingType: 'reps' });
    const id = created.body.id;

    const renamed = await agent
      .patch(`/api/exercises/${id}`)
      .send({ name: `${name} renamed` });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({
      id,
      name: `${name} renamed`,
      isCustom: true,
    });

    const hijack = await otherAgent
      .patch(`/api/exercises/${id}`)
      .send({ name: 'Hijacked' });
    expect(hijack.status).toBe(404);

    const hijackArchive = await otherAgent.delete(`/api/exercises/${id}`);
    expect(hijackArchive.status).toBe(404);

    const archived = await agent.delete(`/api/exercises/${id}`);
    expect(archived.status).toBe(204);

    const afterArchive = await agent
      .patch(`/api/exercises/${id}`)
      .send({ name: 'Again' });
    expect(afterArchive.status).toBe(404);

    const list = await agent.get('/api/exercises');
    expect(
      list.body.data.find((exercise: { id: string }) => exercise.id === id),
    ).toBeUndefined();
  });

  it('rejects changes to built-in exercises', async () => {
    const list = await agent.get('/api/exercises');
    const builtIn = list.body.data.find(
      (exercise: { name: string }) => exercise.name === 'Push-up',
    );

    const renamed = await agent
      .patch(`/api/exercises/${builtIn.id}`)
      .send({ name: 'Renamed push-up' });
    expect(renamed.status).toBe(400);

    const archived = await agent.delete(`/api/exercises/${builtIn.id}`);
    expect(archived.status).toBe(400);
  });

  it('reports malformed and unknown ids as not found', async () => {
    const malformed = await agent
      .patch('/api/exercises/not-a-uuid')
      .send({ name: 'Whatever' });
    expect(malformed.status).toBe(404);

    const unknown = await agent.delete(
      '/api/exercises/00000000-0000-4000-8000-000000000000',
    );
    expect(unknown.status).toBe(404);
  });
});
