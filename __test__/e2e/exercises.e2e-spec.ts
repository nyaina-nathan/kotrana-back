import request from 'supertest';
import {
  addLibraryExercise,
  createTestApp,
  createTestLibraryExercise,
  signUpAndIn,
  uniquePrefix,
  type TestAgent,
  type TestApp,
} from './support.js';

describe('Exercises (e2e)', () => {
  let context: TestApp;
  let agent: TestAgent;
  let otherAgent: TestAgent;
  let firstLibraryId: string;
  let secondLibraryId: string;
  let thirdLibraryId: string;
  let sequence = 0;
  const prefix = uniquePrefix('exercises-e2e');
  const libraryPrefix = `${prefix}-library`;
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  beforeAll(async () => {
    context = await createTestApp();
    agent = await signUpAndIn(context.app, nextEmail());
    otherAgent = await signUpAndIn(context.app, nextEmail());
    firstLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Test Press ${prefix}`,
      { trackingMuscles: ['chest'] },
    );
    secondLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Test Row ${prefix}`,
      { trackingMuscles: ['lats'] },
    );
    thirdLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Archived Test ${prefix}`,
    );
  });

  afterAll(async () => {
    await context.prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await context.prisma.library_exercises.deleteMany({
      where: { id: { startsWith: libraryPrefix } },
    });
    await context.app.close();
  });

  it('requires authentication', async () => {
    const server = context.app.getHttpServer();
    expect((await request(server).get('/api/exercises')).status).toBe(401);
    expect(
      (
        await request(server)
          .post('/api/exercises')
          .send({ libraryExerciseId: firstLibraryId })
      ).status,
    ).toBe(401);
  });

  it('lists only the exercises the user added', async () => {
    const initiallyEmpty = await otherAgent.get('/api/exercises');
    expect(initiallyEmpty.status).toBe(200);
    expect(initiallyEmpty.body).toEqual({ data: [] });

    const added = await addLibraryExercise(agent, firstLibraryId);
    expect(added).toMatchObject({
      id: expect.any(String),
      libraryExerciseId: firstLibraryId,
      name: `Test Press ${prefix}`,
      trackingType: 'reps',
      imageUrl: null,
      primaryMuscles: ['chest'],
      equipment: 'body only',
      level: 'beginner',
    });

    await addLibraryExercise(agent, secondLibraryId);

    const mine = await agent.get('/api/exercises');
    expect(mine.status).toBe(200);
    expect(
      mine.body.data.map((exercise: { name: string }) => exercise.name),
    ).toEqual([`Test Press ${prefix}`, `Test Row ${prefix}`]);

    const searched = await agent
      .get('/api/exercises')
      .query({ search: 'press' });
    expect(
      searched.body.data.map(
        (exercise: { libraryExerciseId: string }) => exercise.libraryExerciseId,
      ),
    ).toEqual([firstLibraryId]);

    const otherList = await otherAgent.get('/api/exercises');
    expect(otherList.body).toEqual({ data: [] });
  });

  it('validates add requests and rejects duplicates', async () => {
    const duplicate = await agent
      .post('/api/exercises')
      .send({ libraryExerciseId: firstLibraryId });
    expect(duplicate.status).toBe(409);

    const missing = await agent
      .post('/api/exercises')
      .send({ libraryExerciseId: `${prefix}-missing` });
    expect(missing.status).toBe(404);

    const invalid = await agent.post('/api/exercises').send({});
    expect(invalid.status).toBe(400);

    const custom = await agent
      .post('/api/exercises')
      .send({ name: 'Custom movement', trackingType: 'reps' });
    expect(custom.status).toBe(400);
  });

  it('updates tracking type, archives, and revives the same row', async () => {
    const list = await agent.get('/api/exercises');
    const exercise = list.body.data.find(
      (item: { libraryExerciseId: string }) =>
        item.libraryExerciseId === secondLibraryId,
    );

    const updated = await agent
      .patch(`/api/exercises/${exercise.id}`)
      .send({ trackingType: 'duration' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: exercise.id,
      trackingType: 'duration',
    });

    expect(
      (
        await otherAgent
          .patch(`/api/exercises/${exercise.id}`)
          .send({ trackingType: 'reps' })
      ).status,
    ).toBe(404);
    expect(
      (
        await agent
          .patch(`/api/exercises/${exercise.id}`)
          .send({ trackingType: 'distance' })
      ).status,
    ).toBe(400);

    const archived = await agent.delete(`/api/exercises/${exercise.id}`);
    expect(archived.status).toBe(204);
    expect(
      (await otherAgent.delete(`/api/exercises/${exercise.id}`)).status,
    ).toBe(404);
    expect((await agent.delete(`/api/exercises/${exercise.id}`)).status).toBe(
      404,
    );

    const afterArchive = await agent.get('/api/exercises');
    expect(
      afterArchive.body.data.find(
        (item: { id: string }) => item.id === exercise.id,
      ),
    ).toBeUndefined();

    const restored = await agent
      .post('/api/exercises')
      .send({ libraryExerciseId: secondLibraryId });
    expect(restored.status).toBe(201);
    expect(restored.body).toMatchObject({
      id: exercise.id,
      trackingType: 'duration',
    });

    const third = await addLibraryExercise(otherAgent, thirdLibraryId);
    expect(third.trackingType).toBe('reps');
    await otherAgent.delete(`/api/exercises/${third.id}`);
  });

  it('reports malformed and unknown ids as not found', async () => {
    expect(
      (
        await agent
          .patch('/api/exercises/not-a-uuid')
          .send({ trackingType: 'reps' })
      ).status,
    ).toBe(404);
    expect((await agent.delete('/api/exercises/not-a-uuid')).status).toBe(404);
    expect(
      (
        await agent
          .patch('/api/exercises/00000000-0000-4000-8000-000000000000')
          .send({ trackingType: 'reps' })
      ).status,
    ).toBe(404);
  });
});
