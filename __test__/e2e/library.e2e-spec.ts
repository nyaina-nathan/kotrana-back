import request from 'supertest';
import {
  createTestApp,
  signUpAndIn,
  uniquePrefix,
  type TestAgent,
  type TestApp,
} from './support.js';

describe('Exercise library (e2e)', () => {
  let context: TestApp;
  let agent: TestAgent;
  let sequence = 0;
  const prefix = uniquePrefix('library-e2e');
  const libraryPrefix = `${prefix}-lib`;
  const muscle = `muscle-${prefix}`;
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  beforeAll(async () => {
    context = await createTestApp();
    agent = await signUpAndIn(context.app, nextEmail());
    await context.prisma.library_exercises.createMany({
      data: Array.from({ length: 26 }, (_, index) => {
        const number = String(index + 1).padStart(2, '0');
        return {
          id: `${libraryPrefix}-${number}`,
          name: `${prefix} Exercise ${number}`,
          primary_muscles: [muscle],
          equipment: index < 20 ? 'dumbbell' : 'body only',
          level: 'beginner',
          force: null,
          mechanic: null,
          category: 'strength',
          instructions: [`Step one for ${number}`, `Step two for ${number}`],
          images:
            index === 0
              ? [`${libraryPrefix}/0.jpg`]
              : index === 1
                ? []
                : [`${libraryPrefix}/${number}/0.jpg`],
        };
      }),
    });
  });

  afterAll(async () => {
    await context.prisma.library_exercises.deleteMany({
      where: { id: { startsWith: libraryPrefix } },
    });
    await context.prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await context.app.close();
  });

  it('requires authentication', async () => {
    const server = context.app.getHttpServer();
    expect((await request(server).get('/api/library/exercises')).status).toBe(
      401,
    );
  });

  it('combines search, muscle and equipment filters with 24-per-page pagination', async () => {
    const firstPage = await agent.get('/api/library/exercises').query({
      search: prefix,
      muscle,
      equipment: 'dumbbell,body only',
      page: 1,
    });
    expect(firstPage.status).toBe(200);
    expect(firstPage.body).toMatchObject({
      page: 1,
      limit: 24,
      total: 26,
      totalPages: 2,
    });
    expect(firstPage.body.data).toHaveLength(24);
    expect(firstPage.body.data.map((item: { id: string }) => item.id)).toEqual(
      Array.from(
        { length: 24 },
        (_, index) => `${libraryPrefix}-${String(index + 1).padStart(2, '0')}`,
      ),
    );

    const secondPage = await agent.get('/api/library/exercises').query({
      search: prefix,
      muscle,
      equipment: 'dumbbell,body only',
      page: 2,
    });
    expect(secondPage.status).toBe(200);
    expect(secondPage.body).toMatchObject({
      page: 2,
      limit: 24,
      total: 26,
      totalPages: 2,
    });
    expect(secondPage.body.data.map((item: { id: string }) => item.id)).toEqual(
      [`${libraryPrefix}-25`, `${libraryPrefix}-26`],
    );

    const dumbbellOnly = await agent.get('/api/library/exercises').query({
      search: prefix,
      muscle,
      equipment: 'dumbbell',
    });
    expect(dumbbellOnly.body).toMatchObject({ total: 20 });
    expect(
      dumbbellOnly.body.data.every(
        (item: { equipment: string }) => item.equipment === 'dumbbell',
      ),
    ).toBe(true);
  });

  it('returns summary fields and derives the first image URL', async () => {
    const response = await agent.get(
      `/api/library/exercises/${libraryPrefix}-01`,
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: `${libraryPrefix}-01`,
      name: `${prefix} Exercise 01`,
      imageUrl: `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${libraryPrefix}/0.jpg`,
      primaryMuscles: [muscle],
      equipment: 'dumbbell',
      level: 'beginner',
      category: 'strength',
      instructions: ['Step one for 01', 'Step two for 01'],
    });
  });

  it('returns null images for exercises without an image and 404 for unknown ids', async () => {
    const noImage = await agent.get(
      `/api/library/exercises/${libraryPrefix}-02`,
    );
    expect(noImage.status).toBe(200);
    expect(noImage.body.imageUrl).toBeNull();

    expect((await agent.get('/api/library/exercises/not-there')).status).toBe(
      404,
    );
    expect(
      (await agent.get('/api/library/exercises').query({ page: 0 })).status,
    ).toBe(400);
  });
});
