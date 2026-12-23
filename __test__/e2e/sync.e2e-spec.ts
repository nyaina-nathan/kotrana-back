import { randomUUID } from 'node:crypto';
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

const days = {
  monday: 'push',
  tuesday: 'pull',
  wednesday: 'rest',
  thursday: 'legs',
  friday: 'arms',
  saturday: 'cardio',
  sunday: 'rest',
};

describe('Sync (e2e)', () => {
  let context: TestApp;
  let sequence = 0;
  let pushUpLibraryId: string;
  let plankLibraryId: string;
  const prefix = uniquePrefix('sync-e2e');
  const libraryPrefix = `${prefix}-library`;
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;
  const nextName = (label: string) => `${label} ${prefix}-${++sequence}`;

  async function newUser(): Promise<TestAgent> {
    return signUpAndIn(context.app, nextEmail());
  }

  async function pull(agent: TestAgent, cursor = 0, changes: unknown[] = []) {
    return agent.post('/api/sync').send({ cursor, changes });
  }

  async function exercisesFor(user: TestAgent): Promise<{
    pushUp: { id: string; name: string };
    plank: { id: string; name: string };
  }> {
    const pushUp = await addLibraryExercise(user, pushUpLibraryId);
    const plank = await addLibraryExercise(user, plankLibraryId);
    await user
      .patch(`/api/exercises/${plank.id}`)
      .send({ trackingType: 'duration' });
    return { pushUp, plank };
  }

  beforeAll(async () => {
    context = await createTestApp();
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
  });

  afterAll(async () => {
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
    const response = await request(context.app.getHttpServer())
      .post('/api/sync')
      .send({ cursor: 0, changes: [] });
    expect(response.status).toBe(401);
  });

  it('pulls exercises added through the API and rejects client-managed exercise changes', async () => {
    const user = await newUser();
    const { pushUp } = await exercisesFor(user);
    const first = await pull(user, 0);
    expect(first.status).toBe(200);
    expect(first.body.rejected).toEqual([]);
    expect(first.body).not.toHaveProperty('builtinExercises');
    expect(first.body.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entity: 'exercise',
          id: pushUp.id,
          op: 'upsert',
          data: {
            name: 'Push-up',
            trackingType: 'reps',
            isCustom: true,
            archivedAt: null,
          },
        }),
      ]),
    );

    const rejected = await pull(user, first.body.cursor, [
      {
        entity: 'exercise',
        id: randomUUID(),
        op: 'upsert',
        data: { name: nextName('Client exercise'), trackingType: 'reps' },
      },
      {
        entity: 'exercise',
        id: pushUp.id,
        op: 'delete',
      },
    ]);
    expect(rejected.status).toBe(200);
    expect(rejected.body.accepted).toEqual([]);
    expect(rejected.body.changes).toEqual([]);
    expect(rejected.body.rejected).toEqual([
      expect.objectContaining({ code: 'forbidden' }),
      expect.objectContaining({ code: 'forbidden' }),
    ]);
  });

  it('applies splits, accepts createdAt, and logs deactivated splits', async () => {
    const user = await newUser();
    const splitA = randomUUID();
    const splitB = randomUUID();
    const nameA = nextName('Split A');
    const nameB = nextName('Split B');

    const created = await pull(user, 0, [
      {
        entity: 'split',
        id: splitA,
        op: 'upsert',
        data: {
          name: nameA,
          days,
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
      {
        entity: 'split',
        id: splitB,
        op: 'upsert',
        data: { name: nameB, days, isActive: false },
      },
    ]);
    expect(created.status).toBe(200);
    expect(created.body.rejected).toEqual([]);
    const splitAChange = created.body.changes.find(
      (change: { id: string }) => change.id === splitA,
    );
    expect(splitAChange.data).toMatchObject({
      name: nameA,
      days,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: expect.any(String),
    });

    const cursor = created.body.cursor;
    const activated = await pull(user, cursor, [
      {
        entity: 'split',
        id: splitB,
        op: 'upsert',
        data: { name: nameB, days, isActive: true },
      },
    ]);
    expect(activated.status).toBe(200);
    expect(activated.body.rejected).toEqual([]);
    const changes = activated.body.changes.filter(
      (change: { entity: string }) => change.entity === 'split',
    );
    expect(
      changes.find(
        (change: { id: string; data: { isActive: boolean } }) =>
          change.id === splitA && change.data.isActive === false,
      ),
    ).toBeDefined();
    expect(
      changes.find(
        (change: { id: string; data: { isActive: boolean } }) =>
          change.id === splitB && change.data.isActive === true,
      ),
    ).toBeDefined();

    const active = await user.get('/api/splits/active');
    expect(active.body.id).toBe(splitB);
    const list = await user.get('/api/splits');
    expect(
      list.body.data.find((split: { id: string }) => split.id === splitA),
    ).toMatchObject({ isActive: false });
  });

  it('is idempotent when replaying the same batch', async () => {
    const user = await newUser();
    const { pushUp } = await exercisesFor(user);
    const exerciseId = pushUp.id;
    const workoutId = randomUUID();
    const setId = randomUUID();
    const batch = [
      {
        entity: 'workout',
        id: workoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-02T10:00:00.000Z',
          finishedAt: null,
          durationMinutes: 0,
          notes: null,
        },
      },
      {
        entity: 'set',
        id: setId,
        op: 'upsert',
        data: {
          workoutId,
          exerciseId,
          position: 1,
          reps: 8,
          durationSeconds: null,
          weightKg: null,
        },
      },
    ];

    const first = await pull(user, 0, batch);
    expect(first.status).toBe(200);
    expect(first.body.rejected).toEqual([]);
    const second = await pull(user, 0, batch);
    expect(second.status).toBe(200);
    expect(second.body.rejected).toEqual([]);

    const me = await user.get('/api/auth/me');
    const userId = me.body.id;
    expect(
      await context.prisma.exercises.count({ where: { user_id: userId } }),
    ).toBe(2);
    expect(
      await context.prisma.workouts.count({ where: { user_id: userId } }),
    ).toBe(1);
    expect(
      await context.prisma.sets.count({
        where: { workouts: { user_id: userId } },
      }),
    ).toBe(1);

    const workouts = await user.get('/api/workouts');
    expect(workouts.body.total).toBe(1);
    const detail = await user.get(`/api/workouts/${workoutId}`);
    expect(detail.body.sets).toHaveLength(1);
  });

  it('propagates soft deletes as delete tombstones and ignores unknown deletes', async () => {
    const user = await newUser();
    const { pushUp } = await exercisesFor(user);
    const exerciseId = pushUp.id;
    const splitId = randomUUID();
    const workoutId = randomUUID();
    const setId = randomUUID();

    const created = await pull(user, 0, [
      {
        entity: 'split',
        id: splitId,
        op: 'upsert',
        data: { name: nextName('Deletable split'), days, isActive: true },
      },
      {
        entity: 'workout',
        id: workoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-03T10:00:00.000Z',
          finishedAt: null,
          durationMinutes: 0,
          notes: null,
        },
      },
      {
        entity: 'set',
        id: setId,
        op: 'upsert',
        data: {
          workoutId,
          exerciseId,
          position: 1,
          reps: 5,
          durationSeconds: null,
          weightKg: null,
        },
      },
    ]);
    expect(created.body.rejected).toEqual([]);
    const cursor = created.body.cursor;
    expect((await user.delete(`/api/exercises/${exerciseId}`)).status).toBe(
      204,
    );

    const deleted = await pull(user, cursor, [
      { entity: 'split', id: splitId, op: 'delete' },
      { entity: 'workout', id: workoutId, op: 'delete' },
      { entity: 'set', id: setId, op: 'delete' },
      { entity: 'workout', id: randomUUID(), op: 'delete' },
    ]);
    expect(deleted.status).toBe(200);
    expect(deleted.body.rejected).toEqual([]);
    expect(deleted.body.changes).toHaveLength(4);

    const workoutChange = deleted.body.changes.find(
      (change: { entity: string }) => change.entity === 'workout',
    );
    expect(workoutChange).toMatchObject({
      id: workoutId,
      op: 'delete',
      data: null,
    });
    const setChange = deleted.body.changes.find(
      (change: { entity: string }) => change.entity === 'set',
    );
    expect(setChange).toMatchObject({ id: setId, op: 'delete', data: null });
    const splitChange = deleted.body.changes.find(
      (change: { entity: string }) => change.entity === 'split',
    );
    expect(splitChange).toMatchObject({
      id: splitId,
      op: 'delete',
      data: null,
    });
    const exerciseChange = deleted.body.changes.find(
      (change: { entity: string }) => change.entity === 'exercise',
    );
    expect(exerciseChange).toMatchObject({
      id: exerciseId,
      op: 'upsert',
      data: {
        isCustom: true,
        archivedAt: expect.any(String),
      },
    });
    expect((await user.get('/api/workouts')).body.total).toBe(0);
    expect((await user.get(`/api/workouts/${workoutId}`)).status).toBe(404);
    expect((await user.get('/api/splits')).body.data).toEqual([]);
    expect((await user.get('/api/splits/active')).body).toBeNull();
    const exercises = await user.get('/api/exercises');
    expect(
      exercises.body.data.some(
        (exercise: { id: string }) => exercise.id === exerciseId,
      ),
    ).toBe(false);

    // Deleting an unknown id is a successful no-op with no tombstone.
    const unknownCursor = deleted.body.cursor;
    const unknown = await pull(user, unknownCursor, [
      { entity: 'set', id: randomUUID(), op: 'delete' },
    ]);
    expect(unknown.status).toBe(200);
    expect(unknown.body.rejected).toEqual([]);
    expect(unknown.body.changes).toEqual([]);
    expect(unknown.body.cursor).toBe(unknownCursor);
  });

  it('round-trips offline workout completion fields and rejects invalid ranges', async () => {
    const user = await newUser();
    const workoutId = randomUUID();
    const created = await pull(user, 0, [
      {
        entity: 'workout',
        id: workoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-04T10:00:00.000Z',
          finishedAt: null,
          durationMinutes: 0,
          notes: null,
        },
      },
    ]);
    expect(created.body.rejected).toEqual([]);

    const finished = await pull(user, created.body.cursor, [
      {
        entity: 'workout',
        id: workoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-04T10:00:00.000Z',
          finishedAt: '2026-07-04T10:42:00.000Z',
          durationMinutes: 42,
          notes: 'Done offline',
        },
      },
    ]);
    expect(finished.status).toBe(200);
    expect(finished.body.rejected).toEqual([]);
    expect(finished.body.changes).toHaveLength(1);
    expect(finished.body.changes[0]).toMatchObject({
      entity: 'workout',
      id: workoutId,
      op: 'upsert',
      data: {
        performedAt: '2026-07-04T10:00:00.000Z',
        finishedAt: '2026-07-04T10:42:00.000Z',
        durationMinutes: 42,
        notes: 'Done offline',
        updatedAt: expect.any(String),
      },
    });

    const detail = await user.get(`/api/workouts/${workoutId}`);
    expect(detail.body).toMatchObject({
      finishedAt: '2026-07-04T10:42:00.000Z',
      durationMinutes: 42,
      notes: 'Done offline',
    });

    const invalid = await pull(user, finished.body.cursor, [
      {
        entity: 'workout',
        id: randomUUID(),
        op: 'upsert',
        data: {
          performedAt: '2026-07-04T10:00:00.000Z',
          finishedAt: '2026-07-04T09:00:00.000Z',
          durationMinutes: 0,
          notes: null,
        },
      },
    ]);
    expect(invalid.status).toBe(200);
    expect(invalid.body.changes).toEqual([]);
    expect(invalid.body.rejected).toEqual([
      expect.objectContaining({
        entity: 'workout',
        code: 'invalid_payload',
      }),
    ]);
  });

  it('collects rejects without aborting valid changes in the same batch', async () => {
    const user = await newUser();
    const other = await newUser();
    const { pushUp, plank } = await exercisesFor(user);
    const { pushUp: otherExercise } = await exercisesFor(other);

    const deletedWorkoutId = randomUUID();
    const deletedWorkout = await pull(user, 0, [
      {
        entity: 'workout',
        id: deletedWorkoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-05T10:00:00.000Z',
          finishedAt: null,
          durationMinutes: 0,
          notes: null,
        },
      },
      { entity: 'workout', id: deletedWorkoutId, op: 'delete' },
    ]);
    expect(deletedWorkout.body.rejected).toEqual([]);
    const cursor = deletedWorkout.body.cursor;

    const validWorkoutId = randomUUID();
    const validSetId = randomUUID();
    const validSplitId = randomUUID();
    const splitName = nextName('Batch split');

    const response = await pull(user, cursor, [
      {
        entity: 'exercise',
        id: pushUp.id,
        op: 'upsert',
        data: { name: nextName('Edited exercise'), trackingType: 'reps' },
      },
      {
        entity: 'exercise',
        id: otherExercise.id,
        op: 'upsert',
        data: { name: nextName('Hijack'), trackingType: 'reps' },
      },
      {
        entity: 'split',
        id: validSplitId,
        op: 'upsert',
        data: { name: splitName, days, isActive: false },
      },
      {
        entity: 'split',
        id: randomUUID(),
        op: 'upsert',
        data: { name: `  ${splitName.toLowerCase()}  `, days, isActive: false },
      },
      {
        entity: 'workout',
        id: validWorkoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-05T11:00:00.000Z',
          finishedAt: null,
          durationMinutes: 0,
          notes: null,
        },
      },
      {
        entity: 'set',
        id: validSetId,
        op: 'upsert',
        data: {
          workoutId: validWorkoutId,
          exerciseId: pushUp.id,
          position: 2,
          reps: 10,
          durationSeconds: null,
          weightKg: null,
        },
      },
      {
        entity: 'set',
        id: randomUUID(),
        op: 'upsert',
        data: {
          workoutId: validWorkoutId,
          exerciseId: randomUUID(),
          position: 3,
          reps: 10,
          durationSeconds: null,
          weightKg: null,
        },
      },
      {
        entity: 'set',
        id: randomUUID(),
        op: 'upsert',
        data: {
          workoutId: validWorkoutId,
          exerciseId: plank.id,
          position: 4,
          reps: 10,
          durationSeconds: null,
          weightKg: null,
        },
      },
      {
        entity: 'set',
        id: randomUUID(),
        op: 'upsert',
        data: {
          workoutId: deletedWorkoutId,
          exerciseId: pushUp.id,
          position: 1,
          reps: 10,
          durationSeconds: null,
          weightKg: null,
        },
      },
    ]);

    expect(response.status).toBe(200);
    expect(
      response.body.rejected.map((item: { code: string }) => item.code).sort(),
    ).toEqual(
      [
        'duplicate_name',
        'forbidden',
        'forbidden',
        'parent_deleted',
        'tracking_type_mismatch',
        'unknown_exercise',
      ].sort(),
    );
    for (const rejection of response.body.rejected) {
      expect(rejection).toEqual({
        entity: expect.any(String),
        id: expect.any(String),
        code: expect.any(String),
        message: expect.any(String),
      });
    }
    expect(
      response.body.rejected.some(
        (item: { id: string; code: string }) =>
          item.id === otherExercise.id && item.code === 'forbidden',
      ),
    ).toBe(true);

    const splitList = await user.get('/api/splits');
    expect(
      splitList.body.data.find(
        (split: { id: string }) => split.id === validSplitId,
      ),
    ).toBeDefined();
    const workout = await user.get(`/api/workouts/${validWorkoutId}`);
    expect(workout.status).toBe(200);
    expect(workout.body.sets).toEqual([
      expect.objectContaining({ id: validSetId, position: 2, reps: 10 }),
    ]);
  });

  it('paginates cursor pulls with hasMore', async () => {
    const user = await newUser();
    const changes = Array.from({ length: 501 }, () => ({
      entity: 'workout',
      id: randomUUID(),
      op: 'upsert',
      data: {
        performedAt: '2026-07-06T10:00:00.000Z',
        finishedAt: null,
        durationMinutes: 0,
        notes: null,
      },
    }));

    const first = await pull(user, 0, changes);
    expect(first.status).toBe(200);
    expect(first.body.rejected).toEqual([]);
    expect(first.body.hasMore).toBe(true);
    expect(first.body.changes).toHaveLength(500);
    expect(first.body.cursor).toBe(first.body.changes[499].seq);

    const second = await pull(user, first.body.cursor);
    expect(second.status).toBe(200);
    expect(second.body.hasMore).toBe(false);
    expect(second.body.changes).toHaveLength(1);
    expect(second.body.changes[0].seq).toBeGreaterThan(first.body.cursor);
    expect(second.body.cursor).toBe(second.body.changes[0].seq);
  });

  it('rejects requests with more than 1000 changes', async () => {
    const user = await newUser();
    const response = await pull(
      user,
      0,
      Array.from({ length: 1001 }, () => ({
        entity: 'workout',
        id: randomUUID(),
        op: 'delete',
      })),
    );
    expect(response.status).toBe(400);
  });

  it('hides soft-deleted rows from existing REST reads and progress/activity', async () => {
    const user = await newUser();
    const { pushUp } = await exercisesFor(user);

    const workout = (
      await user
        .post('/api/workouts')
        .send({ performedAt: '2026-07-07T10:00:00.000Z' })
    ).body;
    const set = (
      await user
        .post(`/api/workouts/${workout.id}/sets`)
        .send({ exerciseId: pushUp.id, reps: 10 })
    ).body;
    await user.post(`/api/workouts/${workout.id}/finish`);

    expect(
      (await user.get(`/api/workouts/${workout.id}`)).body.sets,
    ).toHaveLength(1);
    const progressBefore = await user.get(
      `/api/exercises/${pushUp.id}/progress`,
    );
    expect(progressBefore.body.history).toHaveLength(1);
    const activityBefore = await user
      .get('/api/activity')
      .query({ from: '2026-07-07', to: '2026-07-07' });
    expect(activityBefore.body.data[0].count).toBe(1);

    await user.delete(`/api/sets/${set.id}`);
    const detailAfterSetDelete = await user.get(`/api/workouts/${workout.id}`);
    expect(detailAfterSetDelete.body.sets).toEqual([]);
    const listAfterSetDelete = await user.get('/api/workouts');
    expect(listAfterSetDelete.body.data[0]).toMatchObject({
      setCount: 0,
      exerciseCount: 0,
    });
    const progressAfterSetDelete = await user.get(
      `/api/exercises/${pushUp.id}/progress`,
    );
    expect(progressAfterSetDelete.body.history).toEqual([]);
    const lastAfterSetDelete = await user.get(
      `/api/exercises/${pushUp.id}/last`,
    );
    expect(lastAfterSetDelete.body.last).toBeNull();

    await user.delete(`/api/workouts/${workout.id}`);
    const listAfterWorkoutDelete = await user.get('/api/workouts');
    expect(listAfterWorkoutDelete.body.total).toBe(0);
    const activityAfterWorkoutDelete = await user
      .get('/api/activity')
      .query({ from: '2026-07-07', to: '2026-07-07' });
    expect(activityAfterWorkoutDelete.body.data[0].count).toBe(0);
  });

  it('pulls change log entries written by existing REST endpoints', async () => {
    const user = await newUser();
    let cursor = 0;

    const createdExercise = await addLibraryExercise(user, pushUpLibraryId);
    const exerciseId = createdExercise.id;

    let sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'exercise',
        id: exerciseId,
        op: 'upsert',
        data: expect.objectContaining({ isCustom: true, archivedAt: null }),
      }),
    ]);
    cursor = sync.body.cursor;

    await user
      .patch(`/api/exercises/${exerciseId}`)
      .send({ trackingType: 'duration' });
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'exercise',
        id: exerciseId,
        op: 'upsert',
        data: expect.objectContaining({ trackingType: 'duration' }),
      }),
    ]);
    cursor = sync.body.cursor;

    await user.delete(`/api/exercises/${exerciseId}`);
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'exercise',
        id: exerciseId,
        op: 'upsert',
        data: expect.objectContaining({ archivedAt: expect.any(String) }),
      }),
    ]);
    cursor = sync.body.cursor;

    const splitA = await user
      .post('/api/splits')
      .send({ name: nextName('REST split A'), days, isActive: true });
    const splitB = await user
      .post('/api/splits')
      .send({ name: nextName('REST split B'), days });
    sync = await pull(user, cursor);
    expect(
      sync.body.changes.some(
        (change: { entity: string; id: string }) =>
          change.entity === 'split' && change.id === splitA.body.id,
      ),
    ).toBe(true);
    expect(
      sync.body.changes.some(
        (change: { entity: string; id: string }) =>
          change.entity === 'split' && change.id === splitB.body.id,
      ),
    ).toBe(true);
    cursor = sync.body.cursor;

    await user.patch(`/api/splits/${splitB.body.id}`).send({ isActive: true });
    sync = await pull(user, cursor);
    expect(
      sync.body.changes.some(
        (change: { entity: string; id: string; data: { isActive: boolean } }) =>
          change.entity === 'split' &&
          change.id === splitA.body.id &&
          change.data.isActive === false,
      ),
    ).toBe(true);
    expect(
      sync.body.changes.some(
        (change: { entity: string; id: string; data: { isActive: boolean } }) =>
          change.entity === 'split' &&
          change.id === splitB.body.id &&
          change.data.isActive === true,
      ),
    ).toBe(true);
    cursor = sync.body.cursor;

    const workout = await user
      .post('/api/workouts')
      .send({ performedAt: '2026-07-08T10:00:00.000Z' });
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'workout',
        id: workout.body.id,
        op: 'upsert',
      }),
    ]);
    cursor = sync.body.cursor;

    const pushUp = await addLibraryExercise(user, pushUpLibraryId);
    await user
      .patch(`/api/exercises/${pushUp.id}`)
      .send({ trackingType: 'reps' });
    sync = await pull(user, cursor);
    cursor = sync.body.cursor;
    const set = await user
      .post(`/api/workouts/${workout.body.id}/sets`)
      .send({ exerciseId: pushUp.id, reps: 9 });
    expect(set.status).toBe(201);
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'set',
        id: set.body.id,
        op: 'upsert',
        data: expect.objectContaining({ reps: 9, position: 1 }),
      }),
    ]);
    cursor = sync.body.cursor;

    await user.patch(`/api/sets/${set.body.id}`).send({ reps: 11 });
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'set',
        id: set.body.id,
        op: 'upsert',
        data: expect.objectContaining({ reps: 11 }),
      }),
    ]);
    cursor = sync.body.cursor;

    await user.post(`/api/workouts/${workout.body.id}/finish`).send({
      finishedAt: '2026-07-08T11:00:00.000Z',
      durationMinutes: 60,
    });
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'workout',
        id: workout.body.id,
        op: 'upsert',
        data: expect.objectContaining({
          finishedAt: '2026-07-08T11:00:00.000Z',
          durationMinutes: 60,
        }),
      }),
    ]);
    cursor = sync.body.cursor;

    await user.delete(`/api/sets/${set.body.id}`);
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'set',
        id: set.body.id,
        op: 'delete',
        data: null,
      }),
    ]);
    cursor = sync.body.cursor;

    await user.delete(`/api/workouts/${workout.body.id}`);
    sync = await pull(user, cursor);
    expect(sync.body.changes).toEqual([
      expect.objectContaining({
        entity: 'workout',
        id: workout.body.id,
        op: 'delete',
        data: null,
      }),
    ]);
  });

  it('reports accepted changes and restores sets when a deleted workout is resurrected', async () => {
    const user = await newUser();
    const { pushUp } = await exercisesFor(user);
    const workoutId = randomUUID();
    const setId = randomUUID();

    const created = await pull(user, 0, [
      {
        entity: 'workout',
        id: workoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-05T10:00:00.000Z',
          finishedAt: '2026-07-05T10:30:00.000Z',
          durationMinutes: 30,
          notes: null,
        },
      },
      {
        entity: 'set',
        id: setId,
        op: 'upsert',
        data: {
          workoutId,
          exerciseId: pushUp.id,
          position: 1,
          reps: 8,
          durationSeconds: null,
          weightKg: null,
        },
      },
    ]);
    expect(created.body.accepted).toEqual([
      { entity: 'workout', id: workoutId },
      { entity: 'set', id: setId },
    ]);
    const cursor = created.body.cursor;

    const deleted = await pull(user, cursor, [
      { entity: 'workout', id: workoutId, op: 'delete' },
    ]);
    expect(deleted.body.changes).toEqual([
      expect.objectContaining({
        entity: 'workout',
        id: workoutId,
        op: 'delete',
      }),
    ]);

    const restored = await pull(user, deleted.body.cursor, [
      {
        entity: 'workout',
        id: workoutId,
        op: 'upsert',
        data: {
          performedAt: '2026-07-05T10:00:00.000Z',
          finishedAt: '2026-07-05T10:30:00.000Z',
          durationMinutes: 30,
          notes: 'Edited on another device',
        },
      },
    ]);
    expect(restored.body.accepted).toEqual([
      { entity: 'workout', id: workoutId },
    ]);
    expect(
      restored.body.changes.some(
        (change: { entity: string; id: string; op: string }) =>
          change.entity === 'set' &&
          change.id === setId &&
          change.op === 'upsert',
      ),
    ).toBe(true);
    const detail = await user.get(`/api/workouts/${workoutId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.sets).toHaveLength(1);
  });
});
