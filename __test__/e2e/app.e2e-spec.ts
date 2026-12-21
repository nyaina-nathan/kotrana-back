import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../../src/app.config.js';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

function cookieValues(
  setCookie: string | string[] | undefined,
  name: string,
): string[] {
  const list = Array.isArray(setCookie)
    ? setCookie
    : setCookie
      ? [setCookie]
      : [];
  return list
    .filter((cookie) => cookie.startsWith(`${name}=`))
    .map((cookie) => cookie.split(';')[0].slice(name.length + 1));
}

function cookieHeader(name: string, value: string): string {
  return `${name}=${value}`;
}

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const prefix = `auth-e2e-${runId}`;
  let sequence = 0;
  const nextEmail = () => `${prefix}-${++sequence}@example.com`;

  async function register(
    email: string,
    password = 'password123',
    displayName = 'Nathan',
  ) {
    return request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password, displayName });
  }

  async function login(email: string, password = 'password123') {
    const agent = request.agent(app.getHttpServer());
    const response = await agent
      .post('/api/auth/login')
      .send({ email, password });
    return { agent, response };
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();

    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.users.deleteMany({
      where: { email: { startsWith: prefix } },
    });
    await app.close();
  });

  it('registers canonical users, rejects duplicates, and does not log in', async () => {
    const email = nextEmail();
    const created = await register(email.toUpperCase());

    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      id: expect.any(String),
      email,
      displayName: 'Nathan',
      createdAt: expect.any(String),
    });
    expect(created.headers['set-cookie']).toBeUndefined();

    const duplicate = await register(email);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Email already registered',
    });

    const invalid = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: 'short', displayName: '' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
    });
    expect(Array.isArray(invalid.body.message)).toBe(true);
  });

  it('logs in with cookies and reads the current user', async () => {
    const email = nextEmail();
    expect((await register(email)).status).toBe(201);

    const wrong = await login(email, 'wrong-password');
    expect(wrong.response.status).toBe(401);
    expect(wrong.response.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Invalid email or password',
    });

    const unknown = await login(nextEmail());
    expect(unknown.response.status).toBe(401);
    expect(unknown.response.body).toEqual(wrong.response.body);

    const { agent, response } = await login(email.toUpperCase());
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ email, displayName: 'Nathan' });
    expect(response.body).not.toHaveProperty('passwordHash');

    const setCookie = response.headers['set-cookie'] as unknown as string[];
    const accessCookie = setCookie.find((cookie) =>
      cookie.startsWith('access_token='),
    );
    const refreshCookie = setCookie.find((cookie) =>
      cookie.startsWith('refresh_token='),
    );
    expect(accessCookie).toContain('HttpOnly');
    expect(accessCookie).toContain('SameSite=Lax');
    expect(accessCookie).toContain('Path=/');
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Lax');
    expect(refreshCookie).toContain('Path=/');

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body).toEqual(response.body);

    const anonymous = await request(app.getHttpServer()).get('/api/auth/me');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Unauthorized',
    });
  });

  it('rotates refresh tokens once and revokes the family on reuse', async () => {
    const email = nextEmail();
    expect((await register(email)).status).toBe(201);
    const { agent, response } = await login(email);
    expect(response.status).toBe(200);

    const oldRefresh = cookieValues(
      response.headers['set-cookie'] as unknown as string[],
      'refresh_token',
    )[0];
    expect(oldRefresh).toBeTruthy();

    const rotated = await agent.post('/api/auth/refresh');
    expect(rotated.status).toBe(204);
    const newRefresh = cookieValues(
      rotated.headers['set-cookie'] as unknown as string[],
      'refresh_token',
    )[0];
    expect(newRefresh).toBeTruthy();
    expect(newRefresh).not.toBe(oldRefresh);

    const reused = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader('refresh_token', oldRefresh));
    expect(reused.status).toBe(401);
    expect(reused.body).toMatchObject({
      statusCode: 401,
      error: 'Unauthorized',
    });

    const afterReuse = await agent.post('/api/auth/refresh');
    expect(afterReuse.status).toBe(401);

    const missing = await request(app.getHttpServer()).post(
      '/api/auth/refresh',
    );
    expect(missing.status).toBe(401);
  });

  it('allows only the configured frontend origin with credentials', async () => {
    const origin = process.env.FRONTEND_URL;
    expect(origin).toBeTruthy();
    const server = app.getHttpServer();

    const allowed = await request(server)
      .get('/api/auth/me')
      .set('Origin', origin!);
    expect(allowed.headers['access-control-allow-origin']).toBe(origin);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const preflight = await request(server)
      .options('/api/auth/login')
      .set('Origin', origin!)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(origin);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(server)
      .get('/api/auth/me')
      .set('Origin', 'https://evil.example.com');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('logs out, clears cookies, and revokes the refresh token', async () => {
    const email = nextEmail();
    expect((await register(email)).status).toBe(201);
    const { agent, response } = await login(email);
    const refresh = cookieValues(
      response.headers['set-cookie'] as unknown as string[],
      'refresh_token',
    )[0];

    const loggedOut = await agent.post('/api/auth/logout');
    expect(loggedOut.status).toBe(204);
    const cleared = loggedOut.headers['set-cookie'] as unknown as string[];
    expect(cleared.some((cookie) => cookie.startsWith('access_token=;'))).toBe(
      true,
    );
    expect(cleared.some((cookie) => cookie.startsWith('refresh_token=;'))).toBe(
      true,
    );

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(401);

    const refreshAfterLogout = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader('refresh_token', refresh));
    expect(refreshAfterLogout.status).toBe(401);

    const anonymousLogout = await request(app.getHttpServer()).post(
      '/api/auth/logout',
    );
    expect(anonymousLogout.status).toBe(401);
  });
});
