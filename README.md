# kotrana-back

Exercise tracker API built with [NestJS](https://nestjs.com/) 12, Prisma 7, and PostgreSQL. It is the backend for the [Kotrana mobile and web client](https://github.com/nyaina-nathan/kotrana-mobile) (`kotrana-expo`) and provides bearer-token authentication, an exercise library seeded from free-exercise-db, user-selected exercises, weekly splits, workouts with sets, progress tracking, body-weight history, activity summaries, and offline sync.

## Features

- JWT authentication with `Authorization: Bearer` access tokens, single-use refresh tokens, rotation, and revocation (HttpOnly cookies are still accepted and set during the transition)
- Exercise library seeded from free-exercise-db, with per-user selected exercises linked back to the library
- Weekly splits with per-day workout labels and one active split
- Workouts with ordered sets, reps or duration tracking, weight units, completion summaries, and pagination
- Last-performance lookup and progress history per exercise
- Daily activity counts with zero-filled gaps
- Append-only body-weight history stored in kilograms
- Push/pull sync endpoint with change cursors, soft-delete tombstones, and per-change rejections
- Request validation with Zod and consistent JSON error responses
- CORS restricted to a configured allow list of front-end origins with credentials enabled
- Docker Compose setups for local development and production

## Tech stack

- Node.js 24 (ESM), TypeScript
- NestJS 12
- Prisma 7 (`prisma-client` generator with the `pg` driver adapter)
- PostgreSQL 15+
- Zod validation, Vitest, oxlint, Docker Compose, GitHub Actions

## Prerequisites

- Node.js 24 and npm
- PostgreSQL 15+ running locally, or Docker

## Getting started

```bash
cp .env.example .env
npm install
npm run prisma:generate
```

Configure `.env` before generating the Prisma client (see [Environment variables](#environment-variables)).

### Database setup

There are no Prisma migrations. Versioned schema SQL lives in `docs/db/` and must be applied in order:

```bash
for file in docs/db/V*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
done
```

Alternatively, the local Docker setup applies these files automatically the first time it creates its database volume.

Then seed the exercise library. The seed is safe to re-run because it upserts by dataset id:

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
| Splits | `GET /splits`, `GET /splits/active`, `POST /splits`, `PATCH /splits/{id}`, `DELETE /splits/{id}` |
| Workouts | `POST /workouts`, `GET /workouts`, `GET /workouts/{id}`, `PATCH /workouts/{id}`, `DELETE /workouts/{id}`, `POST /workouts/{id}/finish` |
| Sets | `POST /workouts/{id}/sets`, `PATCH /sets/{id}`, `DELETE /sets/{id}` |
| Progress | `GET /exercises/{id}/last`, `GET /exercises/{id}/progress` |
| Activity | `GET /activity` |
| Body weights | `GET /body-weights`, `POST /body-weights` |
| Sync | `POST /sync` |

Authentication uses `Authorization: Bearer <accessToken>`. `POST /auth/login` returns the user fields plus `accessToken`, `refreshToken`, and `expiresIn` (flat, so cookie-era clients keep working); `POST /auth/refresh` and `POST /auth/logout` take `{ refreshToken }` in the body. During the transition, login and refresh also set HttpOnly `access_token`/`refresh_token` cookies and the API still accepts the access cookie (and refresh cookie) when the request body or Authorization header has none, so cookie clients keep working. `POST /auth/register`, `/auth/login`, `/auth/refresh`, and `/auth/logout` are public; every other route requires a valid access token. Errors always return `{ statusCode, error, message }`, where `message` may be a list of validation messages.

Notes on resource behavior:

- Users can only read or change their own exercises, splits, workouts, sets, and body weights. Other users' resources are reported as `404`.
- A set's `reps` or `durationSeconds` must match the exercise's `trackingType`. Weights are stored in kilograms along with the unit they were entered in (`kg` or `lbs`).
- Splits store a name and a Monday-to-Sunday map of day labels; at most one split per user is active.
- Progress and activity only count finished workouts. Activity groups workouts by UTC date and zero-fills gaps between the requested `from` and `to` dates.
- Body weights are an append-only history. Readings can be filtered with `from`/`to`; there are no update or delete endpoints.
- Deletes of workouts, sets, and splits are soft deletes: rows are hidden from REST reads and appear as `op: delete` tombstones through `/sync`.

`POST /sync` accepts `{ cursor, changes }`, where each change is `{ entity, id, op, data }` with `op` equal to `upsert` or `delete`. Supported entities are `exercise`, `split`, `workout`, `set`, and `bodyWeight`. The response contains the new `cursor`, pulled `changes`, `hasMore`, and the `accepted` and `rejected` submissions.

> [!NOTE]
> CORS allows the origins listed in `FRONTEND_URLS`. Credentials are enabled while cookie clients are still supported.

## Database

Schema versions live in `docs/db/` and must be applied in filename order:

| File | Changes |
| --- | --- |
| `V1__table_init.sql` | `users`, `refresh_tokens`, `exercises`, `workouts`, `sets`, and seeded built-in exercises |
| `V2__auth_refresh_tokens.sql` | Refresh-token families, expiry, usage, and claims metadata |
| `V3__splits.sql` | Weekly `splits` table |
| `V4__split_names.sql` | Split names and per-user uniqueness |
| `V5__workout_duration.sql` | Whole-minute workout duration |
| `V6__sync.sql` | Soft deletes, update timestamps, and the sync change log |
| `V7__set_weight_unit.sql` | Per-set weight unit and kilogram precision |
| `V8__body_weights.sql` | Append-only body-weight history |
| `V9__exercise_library.sql` | `library_exercises` and the user-to-library exercise link; clears exercise, workout, set, split, body-weight, and sync data created under the old model |

Prisma models are in `prisma/schema.prisma`; the generated client is written to `src/prisma/generated` (gitignored) by `npm run prisma:generate`. Regenerate it after schema changes. The SQL files remain the source of truth for schema changes.

> [!WARNING]
> The production Docker setup does not apply `docs/db/*.sql` automatically. Apply pending schema changes to the remote database separately before deploying.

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

# lint and typecheck
npm run lint
npx tsc --noEmit -p tsconfig.json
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

# production API against a remote database
docker compose --profile prod up -d --build
```

The `local` profile starts PostgreSQL 16 with a `pgdata` volume and the API connected to it. The `prod` profile runs only the API image and reads its configuration from `.env.production`, which must define `DATABASE_URL` for the remote database along with `JWT_SECRET`, `FRONTEND_URLS`, and `COOKIE_SECURE=true`.

## Project structure

```text
src/
  app.config.ts        global prefix, cookie parser, CORS
  app.module.ts        root module, env validation, global pipe and filter
  main.ts              bootstrap
  activity/            daily workout counts
  auth/                registration, login, refresh tokens, bearer and cookie auth
  body-weights/        append-only body-weight readings
  common/              exception filter, resource ID pipe
  config/              Zod environment schema
  exercises/           user-selected exercises linked to the library
  library/             searchable exercise library
  prisma/              PrismaService and generated client (gitignored)
  progress/            last performance and progress history
  split/               weekly splits and active split
  sync/                push/pull sync and change log
  workouts/            workouts, sets, finish summaries
__test__/
  unit/                unit specs mirroring src/
  e2e/                 end-to-end specs and shared test helpers
docs/
  api/openapi.yml      API contract
  db/                  versioned schema SQL
scripts/
  seed-library.ts      exercise library seed
prisma/schema.prisma   Prisma models
Dockerfile             multi-stage production image
docker-compose.yml     local and prod profiles
```

## Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pushes and pull requests to `main` against a PostgreSQL 16 service. It installs dependencies, generates the Prisma client, applies the schema SQL, then runs lint, typecheck, build, unit tests, and e2e tests.
