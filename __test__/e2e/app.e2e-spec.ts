import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../../src/app.config.js';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

// Runs before AppModule is imported: ConfigModule validates the environment at
// import time.
const ALLOWED_ORIGINS = vi.hoisted(() => {
  const origins = ['http://localhost:5173', 'https://app.example.com'];
  process.env.FRONTEND_URLS = origins.join(',');
  return origins;
});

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

function bearer(token: string): string {
  return `Bearer ${token}`;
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

  it('logs in with tokens and cookies and reads the current user', async () => {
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
    expect(response.body).toEqual({
      id: expect.any(String),
      email,
      displayName: 'Nathan',
      createdAt: expect.any(String),
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      expiresIn: expect.any(Number),
    });
    expect(response.body).not.toHaveProperty('passwordHash');
    const { accessToken, refreshToken, expiresIn, ...user } = response.body;
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();
    expect(expiresIn).toEqual(expect.any(Number));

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

    const server = app.getHttpServer();

    const meWithBearer = await request(server)
      .get('/api/auth/me')
      .set('Authorization', bearer(response.body.accessToken));
    expect(meWithBearer.status).toBe(200);
    expect(meWithBearer.body).toEqual(user);

    // Cookie clients keep working during the transition.
    const meWithCookie = await agent.get('/api/auth/me');
    expect(meWithCookie.status).toBe(200);
    expect(meWithCookie.body).toEqual(user);

    const meWithBoth = await agent
      .get('/api/auth/me')
      .set('Authorization', bearer(response.body.accessToken));
    expect(meWithBoth.status).toBe(200);

    const invalidBearer = await request(server)
      .get('/api/auth/me')
      .set('Authorization', bearer('not-a-jwt'));
    expect(invalidBearer.status).toBe(401);

    const anonymous = await request(server).get('/api/auth/me');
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
    const { response } = await login(email);
    expect(response.status).toBe(200);

    const oldRefresh = response.body.refreshToken as string;
    expect(oldRefresh).toBeTruthy();
    const server = app.getHttpServer();

    const rotated = await request(server)
      .post('/api/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(rotated.status).toBe(200);
    expect(rotated.body).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      expiresIn: expect.any(Number),
    });
    const newRefresh = rotated.body.refreshToken as string;
    expect(newRefresh).not.toBe(oldRefresh);

    const me = await request(server)
      .get('/api/auth/me')
      .set('Authorization', bearer(rotated.body.accessToken as string));
    expect(me.status).toBe(200);

    const reused = await request(server)
      .post('/api/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(reused.status).toBe(401);
    expect(reused.body).toMatchObject({
      statusCode: 401,
      error: 'Unauthorized',
    });

    const afterReuse = await request(server)
      .post('/api/auth/refresh')
      .send({ refreshToken: newRefresh });
    expect(afterReuse.status).toBe(401);

    const missing = await request(server).post('/api/auth/refresh');
    expect(missing.status).toBe(401);
  });

  it('still refreshes cookie clients during the transition', async () => {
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
    expect(rotated.status).toBe(200);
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

    const afterReuse = await agent.post('/api/auth/refresh');
    expect(afterReuse.status).toBe(401);
  });

  it('allows only the configured frontend origins with credentials', async () => {
    const server = app.getHttpServer();

    for (const origin of ALLOWED_ORIGINS) {
      const allowed = await request(server)
        .get('/api/auth/me')
        .set('Origin', origin);
      expect(allowed.headers['access-control-allow-origin']).toBe(origin);
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const preflight = await request(server)
        .options('/api/auth/me')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization,content-type');
      expect(preflight.status).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(origin);
      expect(preflight.headers['access-control-allow-credentials']).toBe(
        'true',
      );
    }

    const denied = await request(server)
      .get('/api/auth/me')
      .set('Origin', 'https://evil.example.com');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('logs out with a refresh token, clears cookies, and revokes the token', async () => {
    const email = nextEmail();
    expect((await register(email)).status).toBe(201);
    const { response } = await login(email);
    const refresh = response.body.refreshToken as string;
    const server = app.getHttpServer();

    const loggedOut = await request(server)
      .post('/api/auth/logout')
      .send({ refreshToken: refresh });
    expect(loggedOut.status).toBe(204);
    const cleared = loggedOut.headers['set-cookie'] as unknown as string[];
    expect(cleared.some((cookie) => cookie.startsWith('access_token=;'))).toBe(
      true,
    );
    expect(cleared.some((cookie) => cookie.startsWith('refresh_token=;'))).toBe(
      true,
    );

    const refreshAfterLogout = await request(server)
      .post('/api/auth/refresh')
      .send({ refreshToken: refresh });
    expect(refreshAfterLogout.status).toBe(401);

    // Cookie clients can still log out without a body.
    const cookieSession = await login(email);
    const cookieRefresh = cookieValues(
      cookieSession.response.headers['set-cookie'] as unknown as string[],
      'refresh_token',
    )[0];
    const cookieLoggedOut = await cookieSession.agent.post('/api/auth/logout');
    expect(cookieLoggedOut.status).toBe(204);
    const me = await cookieSession.agent.get('/api/auth/me');
    expect(me.status).toBe(401);
    const cookieRefreshAfterLogout = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader('refresh_token', cookieRefresh));
    expect(cookieRefreshAfterLogout.status).toBe(401);

    // Logging out without any token is a no-op, not an auth check.
    const anonymousLogout = await request(server).post('/api/auth/logout');
    expect(anonymousLogout.status).toBe(204);
  });
});
