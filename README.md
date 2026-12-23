# kotrana-back

Exercise tracker API built with [NestJS](https://nestjs.com/) 12, Prisma 7, and PostgreSQL. It provides bearer-token authentication (with cookie fallback during the transition), a searchable exercise library seeded from free-exercise-db, user-selected exercises, workouts with sets, and progress tracking.

## Features

- JWT authentication with `Authorization: Bearer` access tokens, single-use refresh tokens, rotation and revocation (HttpOnly cookies are still accepted and set during the transition)
- Exercise library seeded from free-exercise-db, with per-user selected exercises linked back to the library
- Workouts with ordered sets, completion summaries, and pagination
- Last-performance lookup and progress history per exercise
- Daily activity counts with zero-filled gaps
- Request validation with Zod and consistent JSON error responses
- CORS restricted to a configured allow list of front-end origins with credentials enabled
- Docker Compose setups for local development and production

## Tech stack

- Node.js 24 (ESM), TypeScript
- NestJS 12
- Prisma 7 (`prisma-client` generator with the `pg` driver adapter)
- PostgreSQL 15+
- Zod validation, Vitest, Docker Compose, GitHub Actions

## Prerequisites

- Node.js 24 and npm
- PostgreSQL 15+ running locally, or Docker

## Getting started

```bash
npm install
npm run prisma:generate
cp .env.example .env
```

Configure `.env` (see [Environment variables](#environment-variables)).

### Database setup

There are no Prisma migrations. Versioned schema SQL lives in `docs/db/` and must be applied in order:

```bash
for file in docs/db/V*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
done
```

Alternatively, the local Docker setup applies these files automatically on first boot.

Then seed the exercise library (safe to re-run; it upserts by dataset id):

```bash
npm run seed:library
```

### Run the API

```bash
# watch mode
npm run start:dev

# compile and run once
npm run build
npm run start:prod
```

The API listens on `http://localhost:3000` by default (override with `PORT`) and is mounted under `/api`.

## Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | - | PostgreSQL connection string |
| `JWT_SECRET` | yes | - | Signing secret, at least 32 characters |
| `ACCESS_TOKEN_TTL` | no | `15m` | Access token lifetime |
| `REFRESH_TOKEN_TTL` | no | `30d` | Refresh token lifetime |
| `REFRESH_TOKEN_ABSOLUTE_TTL` | no | `90d` | Maximum refresh-token family lifetime |
| `COOKIE_SECURE` | no | - | Set to `true` to mark auth cookies `Secure` (use in production over HTTPS). Cookies are only set for cookie-based clients during the transition |
| `FRONTEND_URLS` | yes | - | Comma-separated list of allowed CORS origins (e.g. `https://app.example.com,https://preview.example.com`); trailing slashes are stripped |
| `FRONTEND_URL` | no | - | Deprecated single-origin alias, used only when `FRONTEND_URLS` is unset |

Invalid or missing required variables fail at startup.

## API reference

All routes are prefixed with `/api`. The full contract lives in [`docs/api/openapi.yml`](docs/api/openapi.yml).

| Resource | Endpoints |
| --- | --- |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| Library | `GET /library/exercises`, `GET /library/exercises/{id}` |
| Exercises | `GET /exercises`, `POST /exercises`, `PATCH /exercises/{id}`, `DELETE /exercises/{id}` |
| Workouts | `POST /workouts`, `GET /workouts`, `GET /workouts/{id}`, `PATCH /workouts/{id}`, `DELETE /workouts/{id}`, `POST /workouts/{id}/finish` |
| Sets | `POST /workouts/{id}/sets`, `PATCH /sets/{id}`, `DELETE /sets/{id}` |
| Progress | `GET /exercises/{id}/last`, `GET /exercises/{id}/progress` |
| Activity | `GET /activity` |

Authentication uses `Authorization: Bearer <accessToken>`. `POST /auth/login` returns the user fields plus `accessToken`, `refreshToken`, and `expiresIn` (flat, so cookie-era clients keep working); `POST /auth/refresh` and `POST /auth/logout` take `{ refreshToken }` in the body. During the transition, login and refresh also set HttpOnly `access_token`/`refresh_token` cookies and the API still accepts the access cookie when no Authorization header is sent, so cookie clients keep working. `POST /auth/register`, `/auth/login`, `/auth/refresh`, and `/auth/logout` are public; every other route requires a valid access token. Errors always return `{ statusCode, error, message }`, where `message` may be a list of validation messages.

> [!NOTE]
> CORS allows the origins listed in `FRONTEND_URLS`. Credentials are enabled while cookie clients are still supported.

## Database

Schema versions live in `docs/db/`:

- `V1__table_init.sql` - `users`, `refresh_tokens`, `exercises`, `workouts`, `sets`, and seeded built-in exercises
- `V2__auth_refresh_tokens.sql` - refresh-token families and rotation metadata
- `V9__exercise_library.sql` - `library_exercises` and the user-to-library exercise link; clears development exercise, workout, set, split, body-weight and sync data from the old model

Prisma models are in `prisma/schema.prisma`; the generated client is written to `src/prisma/generated` (gitignored) by `npm run prisma:generate`. Regenerate it after schema changes.

> [!WARNING]
> The production Docker setup does not apply `docs/db/*.sql` automatically. Apply schema changes to the distant database separately before deploying.

## Testing

Tests live under `__test__/`, split into unit and end-to-end suites:

```bash
# unit tests
npm test

# watch mode
npm run test:watch

# coverage
npm run test:cov

# e2e tests
npm run test:e2e
```

Single test file:

```bash
npx vitest run __test__/unit/auth/prisma-refresh-token.store.spec.ts
npx vitest run --config ./vitest.config.e2e.ts __test__/e2e/app.e2e-spec.ts
```

> [!NOTE]
> Tests are not hermetic: even the unit suite connects to a live PostgreSQL database, and e2e tests boot the full application. A database migrated with `docs/db/*.sql` must be reachable at `DATABASE_URL` before running them.

## Docker

```bash
# local API + Postgres (schema applied on first boot)
docker compose --profile local up --build

# only Postgres, for running the API on the host with hot reload
docker compose --profile local up -d postgres

# production API against a distant database
docker compose --profile prod up -d --build
```

The `local` profile starts PostgreSQL 16 with a `pgdata` volume and the API connected to it. The `prod` profile runs only the API image and reads its configuration from `.env.production`, which must define `DATABASE_URL` for the distant database along with `JWT_SECRET`, `FRONTEND_URLS`, and `COOKIE_SECURE=true`.

## Project structure

```text
src/
  app.config.ts        global prefix, cookie parser, CORS
  app.module.ts        root module, env validation, global pipe and filter
  main.ts              bootstrap
  auth/                registration, login, refresh tokens, bearer and cookie auth
  common/              exception filter, resource ID pipe
  config/              Zod environment schema
  exercises/           built-in and custom exercises
  workouts/            workouts, sets, finish summaries
  progress/            last performance and progress history
  activity/            daily workout counts
  prisma/              PrismaService and generated client (gitignored)
__test__/
  unit/                unit specs mirroring src/
  e2e/                 end-to-end specs and shared test helpers
docs/
  api/openapi.yml      API contract
  db/                  versioned schema SQL
prisma/schema.prisma    Prisma models
Dockerfile               multi-stage production image
docker-compose.yml       local and prod profiles
```

## Continuous integration

`.github/workflows/ci.yml` runs on pushes and pull requests to `main` against a PostgreSQL 16 service. It installs dependencies, generates the Prisma client, applies the schema, then runs lint, typecheck, build, unit tests, and e2e tests.
