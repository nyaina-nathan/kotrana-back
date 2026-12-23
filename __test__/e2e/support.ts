import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../../src/app.config.js';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

export interface TestApp {
  app: INestApplication<App>;
  prisma: PrismaService;
}

type RequestBuilder = ReturnType<ReturnType<typeof request>['get']>;

/** Sends every request with `Authorization: Bearer <accessToken>`. */
export class TestAgent {
  constructor(
    private readonly server: App,
    private readonly accessToken: string,
  ) {}

  private withAuth(test: RequestBuilder): RequestBuilder {
    return test.set('Authorization', `Bearer ${this.accessToken}`);
  }

  get(url: string): RequestBuilder {
    return this.withAuth(request(this.server).get(url));
  }

  post(url: string): RequestBuilder {
    return this.withAuth(request(this.server).post(url));
  }

  put(url: string): RequestBuilder {
    return this.withAuth(request(this.server).put(url));
  }

  patch(url: string): RequestBuilder {
    return this.withAuth(request(this.server).patch(url));
  }

  delete(url: string): RequestBuilder {
    return this.withAuth(request(this.server).delete(url));
  }
}

export function uniquePrefix(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function createTestApp(): Promise<TestApp> {
  const module = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 }))
    .compile();

  const app = module.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

export async function signUpAndIn(
  app: INestApplication<App>,
  email: string,
): Promise<TestAgent> {
  const server = app.getHttpServer();
  const registered = await request(server)
    .post('/api/auth/register')
    .send({ email, password: 'password123', displayName: 'E2E User' });
  if (registered.status !== 201) {
    throw new Error(`Register failed with ${registered.status}`);
  }

  const loggedIn = await request(server)
    .post('/api/auth/login')
    .send({ email, password: 'password123' });
  if (loggedIn.status !== 200) {
    throw new Error(`Login failed with ${loggedIn.status}`);
  }
  const accessToken = (loggedIn.body as { accessToken?: unknown }).accessToken;
  if (typeof accessToken !== 'string' || accessToken.length === 0) {
    throw new Error('Login response did not include an access token');
  }
  return new TestAgent(server, accessToken);
}

export async function createTestLibraryExercise(
  prisma: PrismaService,
  idPrefix: string,
  name: string,
  input: { trackingMuscles?: string[] } = {},
): Promise<string> {
  const id = `${idPrefix}-${randomUUID()}`;
  await prisma.library_exercises.create({
    data: {
      id,
      name,
      primary_muscles: input.trackingMuscles ?? ['chest'],
      equipment: 'body only',
      level: 'beginner',
      instructions: [`Do ${name}`],
      images: [],
    },
  });
  return id;
}

export async function addLibraryExercise(
  agent: TestAgent,
  libraryExerciseId: string,
): Promise<{ id: string; name: string; trackingType: string }> {
  const added = await agent.post('/api/exercises').send({ libraryExerciseId });
  if (added.status !== 201) {
    throw new Error(
      `Adding exercise failed with ${added.status}: ${JSON.stringify(added.body)}`,
    );
  }
  return added.body;
}
