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

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

describe('Workouts and sets (e2e)', () => {
  let context: TestApp;
  let agent: TestAgent;
  let otherAgent: TestAgent;
  let pushUpId: string;
  let plankId: string;
  let pushUpLibraryId: string;
  let plankLibraryId: string;
  let sequence = 0;
  const prefix = uniquePrefix('workouts-e2e');
  const libraryPrefix = `${prefix}-library`;
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  async function exercisesFor(userAgent: TestAgent): Promise<{
    pushUpId: string;
    plankId: string;
  }> {
    const pushUp = await addLibraryExercise(userAgent, pushUpLibraryId);
    const plank = await addLibraryExercise(userAgent, plankLibraryId);
    const tracking = await userAgent
      .patch(`/api/exercises/${plank.id}`)
      .send({ trackingType: 'duration' });
    if (tracking.status !== 200) {
      throw new Error(`Setting tracking type failed with ${tracking.status}`);
    }
    return { pushUpId: pushUp.id, plankId: plank.id };
  }

  beforeAll(async () => {
    context = await createTestApp();
    agent = await signUpAndIn(context.app, nextEmail());
    otherAgent = await signUpAndIn(context.app, nextEmail());

    pushUpLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      'Push-up',
    );
    plankLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      'Plank',
    );
    ({ pushUpId, plankId } = await exercisesFor(agent));
    await exercisesFor(otherAgent);
  });

  afterAll(async () => {
    // Remove sets through their workouts before the user cascade deletes
    // exercises, which sets reference with ON DELETE NO ACTION.
    await context.prisma.workouts.deleteMany({
      where: { users: { is: { email: { startsWith: prefix } } } },
    });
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
    expect((await request(server).get('/api/workouts')).status).toBe(401);
    expect((await request(server).post('/api/workouts').send({})).status).toBe(
      401,
    );
    expect(
      (
        await request(server)
          .post(`/api/workouts/${MISSING_ID}/sets`)
          .send({ exerciseId: pushUpId, reps: 1 })
      ).status,
    ).toBe(401);
    expect(
      (await request(server).delete(`/api/sets/${MISSING_ID}`)).status,
    ).toBe(401);
  });

  it('creates workouts with optional fields', async () => {
    const empty = await agent.post('/api/workouts');
    expect(empty.status).toBe(201);
    expect(empty.body).toEqual({
      id: expect.any(String),
      performedAt: expect.any(String),
      finishedAt: null,
      durationMinutes: 0,
      notes: null,
    });

    const withData = await agent.post('/api/workouts').send({
      performedAt: '2026-12-21T17:00:00Z',
      notes: 'Chest day',
    });
    expect(withData.status).toBe(201);
    expect(withData.body).toMatchObject({
      performedAt: '2026-12-21T17:00:00.000Z',
      finishedAt: null,
      durationMinutes: 0,
      notes: 'Chest day',
    });

    const invalid = await agent
      .post('/api/workouts')
      .send({ performedAt: 'yesterday' });
    expect(invalid.status).toBe(400);
  });

  it('lists workouts with date filters, pagination and counts', async () => {
    const listAgent = await signUpAndIn(context.app, nextEmail());
    const listExercises = await exercisesFor(listAgent);
    const first = (
      await listAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-01-10T10:00:00Z', notes: 'First' })
    ).body;
    const second = (
      await listAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-01-11T10:00:00Z', notes: 'Second' })
    ).body;

    await listAgent
      .post(`/api/workouts/${first.id}/sets`)
      .send({ exerciseId: listExercises.pushUpId, reps: 10 });
    await listAgent
      .post(`/api/workouts/${first.id}/sets`)
      .send({ exerciseId: listExercises.pushUpId, reps: 8 });
    await listAgent
      .post(`/api/workouts/${second.id}/sets`)
      .send({ exerciseId: listExercises.pushUpId, reps: 12 });
    await listAgent
      .post(`/api/workouts/${second.id}/sets`)
      .send({ exerciseId: listExercises.plankId, durationSeconds: 30 });

    const all = await listAgent.get('/api/workouts');
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ page: 1, limit: 20, total: 2 });
    expect(all.body.data.map((workout: { id: string }) => workout.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(all.body.data[0]).toMatchObject({
      exerciseCount: 2,
      setCount: 2,
      notes: 'Second',
    });
    expect(all.body.data[1]).toMatchObject({
      exerciseCount: 1,
      setCount: 2,
    });

    const fromSecond = await listAgent
      .get('/api/workouts')
      .query({ from: '2026-01-11T00:00:00Z' });
    expect(
      fromSecond.body.data.map((workout: { id: string }) => workout.id),
    ).toEqual([second.id]);

    const toFirst = await listAgent
      .get('/api/workouts')
      .query({ to: '2026-01-10T23:59:59Z' });
    expect(
      toFirst.body.data.map((workout: { id: string }) => workout.id),
    ).toEqual([first.id]);

    const page2 = await listAgent
      .get('/api/workouts')
      .query({ page: 2, limit: 1 });
    expect(page2.body).toMatchObject({ page: 2, limit: 1, total: 2 });
    expect(
      page2.body.data.map((workout: { id: string }) => workout.id),
    ).toEqual([first.id]);

    const badPage = await listAgent.get('/api/workouts').query({ page: 0 });
    expect(badPage.status).toBe(400);
  });

  it('reads, updates, and deletes workouts with ownership checks', async () => {
    const workout = (await agent.post('/api/workouts').send({ notes: 'Start' }))
      .body;

    const detail = await agent.get(`/api/workouts/${workout.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ id: workout.id, sets: [] });

    expect((await otherAgent.get(`/api/workouts/${workout.id}`)).status).toBe(
      404,
    );
    expect(
      (
        await otherAgent
          .patch(`/api/workouts/${workout.id}`)
          .send({ notes: 'hijacked' })
      ).status,
    ).toBe(404);
    expect(
      (await otherAgent.delete(`/api/workouts/${workout.id}`)).status,
    ).toBe(404);
    expect(
      (await otherAgent.post(`/api/workouts/${workout.id}/finish`)).status,
    ).toBe(404);

    const updated = await agent
      .patch(`/api/workouts/${workout.id}`)
      .send({ notes: 'Chest and core', performedAt: '2026-03-01T09:00:00Z' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: workout.id,
      notes: 'Chest and core',
      performedAt: '2026-03-01T09:00:00.000Z',
    });

    const noop = await agent.patch(`/api/workouts/${workout.id}`).send({});
    expect(noop.status).toBe(200);
    expect(noop.body).toMatchObject({
      id: workout.id,
      notes: 'Chest and core',
    });

    const removed = await agent.delete(`/api/workouts/${workout.id}`);
    expect(removed.status).toBe(204);
    expect((await agent.get(`/api/workouts/${workout.id}`)).status).toBe(404);
    expect((await agent.delete(`/api/workouts/${workout.id}`)).status).toBe(
      404,
    );
  });

  it('adds sets with server-assigned positions and validates them', async () => {
    const workout = (await agent.post('/api/workouts')).body;

    const first = await agent
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: pushUpId, reps: 12 });
    expect(first.status).toBe(201);
    expect(first.body).toEqual({
      id: expect.any(String),
      exerciseId: pushUpId,
      position: 1,
      reps: 12,
      durationSeconds: null,
      weightKg: null,
      weightUnit: 'kg',
    });

    const second = await agent
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: pushUpId, reps: 8, weightKg: 12.5 });
    expect(second.status).toBe(201);
    expect(second.body).toMatchObject({
      position: 2,
      weightKg: 12.5,
      weightUnit: 'kg',
    });

    const pounds = await agent
      .post(`/api/workouts/${workout.id}/sets`)
      .send({
        exerciseId: pushUpId,
        reps: 5,
        weightKg: 22.25,
        weightUnit: 'lbs',
      });
    expect(pounds.status).toBe(201);
    expect(pounds.body).toMatchObject({
      position: 3,
      weightKg: 22.25,
      weightUnit: 'lbs',
    });

    const third = await agent
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: plankId, durationSeconds: 30 });
    expect(third.status).toBe(201);
    expect(third.body).toMatchObject({
      position: 4,
      reps: null,
      durationSeconds: 30,
    });

    const detail = await agent.get(`/api/workouts/${workout.id}`);
    expect(
      detail.body.sets.map((set: { position: number }) => set.position),
    ).toEqual([1, 2, 3, 4]);

    const invalidBodies = [
      { exerciseId: plankId, reps: 5 },
      { exerciseId: pushUpId, durationSeconds: 5 },
      { exerciseId: pushUpId, reps: 5, durationSeconds: 5 },
      { exerciseId: pushUpId },
      { exerciseId: pushUpId, reps: 0 },
      { exerciseId: pushUpId, reps: 5, weightKg: -1 },
      { exerciseId: pushUpId, reps: 5, weightKg: 1000 },
      { exerciseId: pushUpId, reps: 5, weightKg: 10, weightUnit: 'stone' },
    ];
    for (const body of invalidBodies) {
      const response = await agent
        .post(`/api/workouts/${workout.id}/sets`)
        .send(body);
      expect(response.status).toBe(400);
    }

    expect(
      (
        await agent
          .post(`/api/workouts/${workout.id}/sets`)
          .send({ exerciseId: MISSING_ID, reps: 5 })
      ).status,
    ).toBe(404);

    const secretLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Secret ${prefix}`,
    );
    const otherExercise = await addLibraryExercise(otherAgent, secretLibraryId);
    expect(
      (
        await agent
          .post(`/api/workouts/${workout.id}/sets`)
          .send({ exerciseId: otherExercise.id, reps: 5 })
      ).status,
    ).toBe(404);

    const archivedLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Archived ${prefix}`,
    );
    const archived = await addLibraryExercise(agent, archivedLibraryId);
    await agent.delete(`/api/exercises/${archived.id}`);
    expect(
      (
        await agent
          .post(`/api/workouts/${workout.id}/sets`)
          .send({ exerciseId: archived.id, reps: 5 })
      ).status,
    ).toBe(404);

    expect(
      (
        await otherAgent
          .post(`/api/workouts/${workout.id}/sets`)
          .send({ exerciseId: pushUpId, reps: 5 })
      ).status,
    ).toBe(404);

    expect(
      (
        await agent
          .post(`/api/workouts/${MISSING_ID}/sets`)
          .send({ exerciseId: pushUpId, reps: 5 })
      ).status,
    ).toBe(404);
  });

  it('assigns unique positions for concurrent sets', async () => {
    const workout = (await agent.post('/api/workouts')).body;

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        agent
          .post(`/api/workouts/${workout.id}/sets`)
          .send({ exerciseId: pushUpId, reps: 1 }),
      ),
    );

    for (const response of responses) {
      expect(response.status).toBe(201);
    }
    const positions = responses
      .map((response) => response.body.position)
      .sort((a: number, b: number) => a - b);
    expect(positions).toEqual([1, 2, 3, 4, 5]);
  });

  it('updates and deletes sets with ownership checks', async () => {
    const workout = (await agent.post('/api/workouts')).body;
    const repsSet = (
      await agent
        .post(`/api/workouts/${workout.id}/sets`)
        .send({ exerciseId: pushUpId, reps: 10 })
    ).body;
    const durationSet = (
      await agent
        .post(`/api/workouts/${workout.id}/sets`)
        .send({ exerciseId: plankId, durationSeconds: 20 })
    ).body;

    const updated = await agent
      .patch(`/api/sets/${repsSet.id}`)
      .send({ reps: 11 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: repsSet.id,
      reps: 11,
      durationSeconds: null,
    });

    const weightOnly = await agent
      .patch(`/api/sets/${durationSet.id}`)
      .send({ weightKg: 0, weightUnit: 'lbs' });
    expect(weightOnly.status).toBe(200);
    expect(weightOnly.body).toMatchObject({
      durationSeconds: 20,
      weightKg: 0,
      weightUnit: 'lbs',
    });

    const clearedWeight = await agent
      .patch(`/api/sets/${durationSet.id}`)
      .send({ weightKg: null, weightUnit: 'kg' });
    expect(clearedWeight.status).toBe(200);
    expect(clearedWeight.body).toMatchObject({
      durationSeconds: 20,
      weightKg: null,
      weightUnit: 'kg',
    });

    expect(
      (await agent.patch(`/api/sets/${durationSet.id}`).send({ reps: 5 }))
        .status,
    ).toBe(400);
    expect(
      (
        await agent
          .patch(`/api/sets/${repsSet.id}`)
          .send({ durationSeconds: 5 })
      ).status,
    ).toBe(400);
    expect(
      (
        await agent
          .patch(`/api/sets/${repsSet.id}`)
          .send({ reps: 5, durationSeconds: 5 })
      ).status,
    ).toBe(400);
    expect(
      (
        await agent
          .patch(`/api/sets/${repsSet.id}`)
          .send({ weightUnit: 'stone' })
      ).status,
    ).toBe(400);
    expect((await agent.patch(`/api/sets/${repsSet.id}`).send({})).status).toBe(
      400,
    );
    expect(
      (await otherAgent.patch(`/api/sets/${repsSet.id}`).send({ reps: 99 }))
        .status,
    ).toBe(404);
    expect((await otherAgent.delete(`/api/sets/${repsSet.id}`)).status).toBe(
      404,
    );

    expect((await agent.delete(`/api/sets/${repsSet.id}`)).status).toBe(204);
    expect((await agent.delete(`/api/sets/${repsSet.id}`)).status).toBe(404);
  });

  it('finishes workouts with per-exercise totals and previous comparison', async () => {
    const finishAgent = await signUpAndIn(context.app, nextEmail());
    const finishExercises = await exercisesFor(finishAgent);
    const finishPushUpId = finishExercises.pushUpId;
    const finishPlankId = finishExercises.plankId;

    const firstWorkout = (
      await finishAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-02-01T10:00:00Z' })
    ).body;
    await finishAgent
      .post(`/api/workouts/${firstWorkout.id}/sets`)
      .send({ exerciseId: finishPushUpId, reps: 10 });
    await finishAgent
      .post(`/api/workouts/${firstWorkout.id}/sets`)
      .send({ exerciseId: finishPushUpId, reps: 10 });
    await finishAgent
      .post(`/api/workouts/${firstWorkout.id}/sets`)
      .send({ exerciseId: finishPlankId, durationSeconds: 30 });

    const firstFinish = await finishAgent.post(
      `/api/workouts/${firstWorkout.id}/finish`,
    );
    expect(firstFinish.status).toBe(200);
    expect(firstFinish.body).toMatchObject({
      id: firstWorkout.id,
      finishedAt: expect.any(String),
    });
    expect(firstFinish.body.exercises).toEqual([
      {
        exerciseId: finishPushUpId,
        name: 'Push-up',
        unit: 'reps',
        previousTotal: null,
        total: 20,
        difference: null,
      },
      {
        exerciseId: finishPlankId,
        name: 'Plank',
        unit: 'duration',
        previousTotal: null,
        total: 30,
        difference: null,
      },
    ]);

    const secondWorkout = (
      await finishAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-02-02T10:00:00Z' })
    ).body;
    await finishAgent
      .post(`/api/workouts/${secondWorkout.id}/sets`)
      .send({ exerciseId: finishPushUpId, reps: 12 });
    await finishAgent
      .post(`/api/workouts/${secondWorkout.id}/sets`)
      .send({ exerciseId: finishPushUpId, reps: 8 });
    await finishAgent
      .post(`/api/workouts/${secondWorkout.id}/sets`)
      .send({ exerciseId: finishPlankId, durationSeconds: 45 });

    const secondFinish = await finishAgent.post(
      `/api/workouts/${secondWorkout.id}/finish`,
    );
    expect(secondFinish.status).toBe(200);
    expect(secondFinish.body.exercises).toEqual([
      {
        exerciseId: finishPushUpId,
        name: 'Push-up',
        unit: 'reps',
        previousTotal: 20,
        total: 20,
        difference: 0,
      },
      {
        exerciseId: finishPlankId,
        name: 'Plank',
        unit: 'duration',
        previousTotal: 30,
        total: 45,
        difference: 15,
      },
    ]);

    const repeat = await finishAgent.post(
      `/api/workouts/${secondWorkout.id}/finish`,
    );
    expect(repeat.status).toBe(200);
    expect(repeat.body.finishedAt).toBe(secondFinish.body.finishedAt);
    expect(repeat.body.exercises).toEqual(secondFinish.body.exercises);

    const emptyWorkout = (await finishAgent.post('/api/workouts')).body;
    const emptyFinish = await finishAgent.post(
      `/api/workouts/${emptyWorkout.id}/finish`,
    );
    expect(emptyFinish.status).toBe(200);
    expect(emptyFinish.body.exercises).toEqual([]);
    expect(emptyFinish.body.finishedAt).toEqual(expect.any(String));
  });

  it('accepts an explicit finish time and rejects one before the workout started', async () => {
    const finishAgent = await signUpAndIn(context.app, nextEmail());
    const { pushUpId: finishPushUpId } = await exercisesFor(finishAgent);

    const workout = (
      await finishAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-02-03T10:00:00Z' })
    ).body;
    await finishAgent
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: finishPushUpId, reps: 10 });

    const tooEarly = await finishAgent
      .post(`/api/workouts/${workout.id}/finish`)
      .send({ finishedAt: '2026-02-03T09:59:59Z' });
    expect(tooEarly.status).toBe(400);

    const explicitFinish = await finishAgent
      .post(`/api/workouts/${workout.id}/finish`)
      .send({ finishedAt: '2026-02-03T11:15:00Z' });
    expect(explicitFinish.status).toBe(200);
    expect(explicitFinish.body.finishedAt).toBe('2026-02-03T11:15:00.000Z');

    const repeatWithOtherTime = await finishAgent
      .post(`/api/workouts/${workout.id}/finish`)
      .send({ finishedAt: '2026-02-03T12:00:00Z' });
    expect(repeatWithOtherTime.status).toBe(200);
    expect(repeatWithOtherTime.body.finishedAt).toBe(
      '2026-02-03T11:15:00.000Z',
    );
    expect(repeatWithOtherTime.body.durationMinutes).toBe(75);
  });

  it('stores explicit duration minutes, falls back to elapsed time, and rejects invalid values', async () => {
    const durationAgent = await signUpAndIn(context.app, nextEmail());
    const { pushUpId: durationPushUpId } = await exercisesFor(durationAgent);

    const explicit = (
      await durationAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-03-01T10:00:00Z' })
    ).body;
    expect(explicit.durationMinutes).toBe(0);

    await durationAgent
      .post(`/api/workouts/${explicit.id}/sets`)
      .send({ exerciseId: durationPushUpId, reps: 5 });

    const invalidDurations = [-1, 1.5, '10'];
    for (const durationMinutes of invalidDurations) {
      const response = await durationAgent
        .post(`/api/workouts/${explicit.id}/finish`)
        .send({ durationMinutes });
      expect(response.status).toBe(400);
    }

    const finished = await durationAgent
      .post(`/api/workouts/${explicit.id}/finish`)
      .send({
        finishedAt: '2026-03-01T11:30:00Z',
        durationMinutes: 42,
      });
    expect(finished.status).toBe(200);
    expect(finished.body).toMatchObject({
      id: explicit.id,
      finishedAt: '2026-03-01T11:30:00.000Z',
      durationMinutes: 42,
    });

    const detail = await durationAgent.get(`/api/workouts/${explicit.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.durationMinutes).toBe(42);

    const list = await durationAgent.get('/api/workouts');
    expect(list.status).toBe(200);
    expect(list.body.data[0].durationMinutes).toBe(42);

    const repeated = await durationAgent
      .post(`/api/workouts/${explicit.id}/finish`)
      .send({
        finishedAt: '2026-03-01T13:00:00Z',
        durationMinutes: 99,
      });
    expect(repeated.status).toBe(200);
    expect(repeated.body).toMatchObject({
      finishedAt: '2026-03-01T11:30:00.000Z',
      durationMinutes: 42,
    });

    const fallback = (
      await durationAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-03-02T10:00:00Z' })
    ).body;
    const fallbackFinish = await durationAgent
      .post(`/api/workouts/${fallback.id}/finish`)
      .send({ finishedAt: '2026-03-02T10:45:20Z' });
    expect(fallbackFinish.status).toBe(200);
    expect(fallbackFinish.body.durationMinutes).toBe(45);

    const becauseEmpty = (
      await durationAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-03-03T10:00:00Z' })
    ).body;
    const zeroFinish = await durationAgent
      .post(`/api/workouts/${becauseEmpty.id}/finish`)
      .send({ finishedAt: '2026-03-03T10:00:10Z' });
    expect(zeroFinish.status).toBe(200);
    expect(zeroFinish.body.durationMinutes).toBe(0);
  });
});
