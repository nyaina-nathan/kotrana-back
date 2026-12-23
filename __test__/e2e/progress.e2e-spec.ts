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

describe('Progress (e2e)', () => {
  let context: TestApp;
  let agent: TestAgent;
  let otherAgent: TestAgent;
  let pushUpId: string;
  let pushUpLibraryId: string;
  let plankLibraryId: string;
  let sequence = 0;
  const prefix = uniquePrefix('progress-e2e');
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
    ({ pushUpId } = await exercisesFor(agent));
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
    expect(
      (await request(server).get(`/api/exercises/${pushUpId}/last`)).status,
    ).toBe(401);
    expect(
      (await request(server).get(`/api/exercises/${pushUpId}/progress`)).status,
    ).toBe(401);
  });

  it('returns an empty last result and progress when never performed', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const userExercises = await exercisesFor(user);

    const last = await user.get(
      `/api/exercises/${userExercises.pushUpId}/last`,
    );
    expect(last.status).toBe(200);
    expect(last.body).toEqual({ last: null });

    const progress = await user.get(
      `/api/exercises/${userExercises.pushUpId}/progress`,
    );
    expect(progress.status).toBe(200);
    expect(progress.body).toEqual({
      exerciseId: userExercises.pushUpId,
      unit: 'reps',
      personalBest: { bestSet: 0, bestTotal: 0 },
      history: [],
    });
  });

  it('returns the most recent performance, optionally excluding a workout', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const userExercises = await exercisesFor(user);
    const { pushUpId: userPushUpId, plankId: userPlankId } = userExercises;
    const earlier = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-04-01T10:00:00Z' })
    ).body;
    await user
      .post(`/api/workouts/${earlier.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 10 });
    await user
      .post(`/api/workouts/${earlier.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 8 });

    const later = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-04-02T10:00:00Z' })
    ).body;
    await user
      .post(`/api/workouts/${later.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 5, weightKg: 12.5 });
    await user
      .post(`/api/workouts/${later.id}/sets`)
      .send({ exerciseId: userPlankId, durationSeconds: 30 });

    const last = await user.get(`/api/exercises/${userPushUpId}/last`);
    expect(last.status).toBe(200);
    expect(last.body).toEqual({
      last: {
        workoutId: later.id,
        performedAt: '2026-04-02T10:00:00.000Z',
        sets: [
          {
            position: 1,
            reps: 5,
            durationSeconds: null,
            weightKg: 12.5,
            weightUnit: 'kg',
          },
        ],
        total: 5,
      },
    });

    const plankLast = await user.get(`/api/exercises/${userPlankId}/last`);
    expect(plankLast.body.last).toEqual({
      workoutId: later.id,
      performedAt: '2026-04-02T10:00:00.000Z',
      sets: [
        {
          position: 2,
          reps: null,
          durationSeconds: 30,
          weightKg: null,
          weightUnit: 'kg',
        },
      ],
      total: 30,
    });

    const excluded = await user
      .get(`/api/exercises/${userPushUpId}/last`)
      .query({ excludeWorkoutId: later.id });
    expect(excluded.body.last).toMatchObject({
      workoutId: earlier.id,
      total: 18,
    });
    expect(
      excluded.body.last.sets.map((set: { reps: number }) => set.reps),
    ).toEqual([10, 8]);

    const otherWorkout = (
      await otherAgent
        .post('/api/workouts')
        .send({ performedAt: '2026-04-03T10:00:00Z' })
    ).body;
    await otherAgent
      .post(`/api/workouts/${otherWorkout.id}/sets`)
      .send({ exerciseId: pushUpId, reps: 100 });

    const stillOwn = await user.get(`/api/exercises/${userPushUpId}/last`);
    expect(stillOwn.body.last.workoutId).toBe(later.id);

    const malformedExclude = await user
      .get(`/api/exercises/${userPushUpId}/last`)
      .query({ excludeWorkoutId: 'not-a-uuid' });
    expect(malformedExclude.status).toBe(400);
  });

  it('hides other users’ custom exercises and unknown ids', async () => {
    const secretLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Secret ${prefix}`,
    );
    const secret = await addLibraryExercise(otherAgent, secretLibraryId);

    expect((await agent.get(`/api/exercises/${secret.id}/last`)).status).toBe(
      404,
    );
    expect(
      (await agent.get(`/api/exercises/${secret.id}/progress`)).status,
    ).toBe(404);
    expect((await agent.get(`/api/exercises/${MISSING_ID}/last`)).status).toBe(
      404,
    );
    expect((await agent.get('/api/exercises/not-a-uuid/last')).status).toBe(
      404,
    );
  });

  it('counts only finished workouts and computes personal bests', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const { pushUpId: userPushUpId } = await exercisesFor(user);
    const first = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-05-01T10:00:00Z' })
    ).body;
    await user
      .post(`/api/workouts/${first.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 10 });
    await user
      .post(`/api/workouts/${first.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 8 });
    await user.post(`/api/workouts/${first.id}/finish`);

    const second = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-05-02T10:00:00Z' })
    ).body;
    await user
      .post(`/api/workouts/${second.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 100 });

    const beforeFinish = await user.get(
      `/api/exercises/${userPushUpId}/progress`,
    );
    expect(beforeFinish.body).toEqual({
      exerciseId: userPushUpId,
      unit: 'reps',
      personalBest: { bestSet: 10, bestTotal: 18 },
      history: [
        {
          workoutId: first.id,
          performedAt: '2026-05-01T10:00:00.000Z',
          total: 18,
          bestSet: 10,
        },
      ],
    });

    await user.post(`/api/workouts/${second.id}/finish`);

    const afterFinish = await user.get(
      `/api/exercises/${userPushUpId}/progress`,
    );
    expect(
      afterFinish.body.history.map(
        (entry: { workoutId: string }) => entry.workoutId,
      ),
    ).toEqual([first.id, second.id]);
    expect(afterFinish.body.history[1]).toMatchObject({
      total: 100,
      bestSet: 100,
    });
    expect(afterFinish.body.personalBest).toEqual({
      bestSet: 100,
      bestTotal: 100,
    });
  });

  it('reports duration exercises in seconds', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const { plankId: userPlankId } = await exercisesFor(user);
    const workout = (await user.post('/api/workouts')).body;
    await user
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: userPlankId, durationSeconds: 30 });
    await user
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: userPlankId, durationSeconds: 45 });
    await user.post(`/api/workouts/${workout.id}/finish`);

    const progress = await user.get(`/api/exercises/${userPlankId}/progress`);
    expect(progress.status).toBe(200);
    expect(progress.body).toMatchObject({
      unit: 'duration',
      personalBest: { bestSet: 45, bestTotal: 75 },
      history: [{ total: 75, bestSet: 45 }],
    });
  });

  it('filters progress by date range', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const { pushUpId: userPushUpId } = await exercisesFor(user);
    const first = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-06-01T10:00:00Z' })
    ).body;
    await user
      .post(`/api/workouts/${first.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 10 });
    await user.post(`/api/workouts/${first.id}/finish`);

    const second = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-06-02T10:00:00Z' })
    ).body;
    await user
      .post(`/api/workouts/${second.id}/sets`)
      .send({ exerciseId: userPushUpId, reps: 20 });
    await user.post(`/api/workouts/${second.id}/finish`);

    const fromSecond = await user
      .get(`/api/exercises/${userPushUpId}/progress`)
      .query({ from: '2026-06-02T00:00:00Z' });
    expect(
      fromSecond.body.history.map(
        (entry: { workoutId: string }) => entry.workoutId,
      ),
    ).toEqual([second.id]);
    expect(fromSecond.body.personalBest).toEqual({
      bestSet: 20,
      bestTotal: 20,
    });

    const toFirst = await user
      .get(`/api/exercises/${userPushUpId}/progress`)
      .query({ to: '2026-06-01T23:59:59Z' });
    expect(
      toFirst.body.history.map(
        (entry: { workoutId: string }) => entry.workoutId,
      ),
    ).toEqual([first.id]);
    expect(toFirst.body.personalBest).toEqual({ bestSet: 10, bestTotal: 10 });

    const malformed = await user
      .get(`/api/exercises/${userPushUpId}/progress`)
      .query({ from: 'last-week' });
    expect(malformed.status).toBe(400);
  });

  it('keeps progress available for archived custom exercises', async () => {
    const user = await signUpAndIn(context.app, nextEmail());
    const archivedLibraryId = await createTestLibraryExercise(
      context.prisma,
      libraryPrefix,
      `Archived ${prefix}`,
    );
    const custom = await addLibraryExercise(user, archivedLibraryId);
    const workout = (await user.post('/api/workouts')).body;
    await user
      .post(`/api/workouts/${workout.id}/sets`)
      .send({ exerciseId: custom.id, reps: 7 });
    await user.post(`/api/workouts/${workout.id}/finish`);
    await user.delete(`/api/exercises/${custom.id}`);

    const progress = await user.get(`/api/exercises/${custom.id}/progress`);
    expect(progress.status).toBe(200);
    expect(progress.body.history).toHaveLength(1);
    expect(progress.body.history[0]).toMatchObject({ total: 7, bestSet: 7 });
  });
});
