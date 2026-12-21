# AGENTS.md

NestJS 12 (ESM) API for an exercise tracker, backed by PostgreSQL through Prisma 7. Every route is under `/api`.

## Commands

- `npm install && npm run prisma:generate` - the Prisma client in `src/prisma/generated` is gitignored; nothing builds or tests before generating it.
- `npm run start:dev` - watch server on `PORT` (3000 by default). Also `npm run build` and `npm run start:prod`.
- Docker: `docker compose --profile local up --build` (API + Postgres with `docs/db/*.sql` applied); `docker compose --profile local up -d postgres` runs only the DB for host dev; `docker compose --profile prod up -d --build` runs the API against the distant DB from `.env.production` (schema not auto-applied).
- `npm run lint` - oxlint, type-aware, over `src/` and `__test__/`. `npm run format` runs Prettier.
- `npm test` - Vitest, unit specs in `__test__/unit/**/*.spec.ts` once (`test:watch` and `test:cov` exist). `npm run test:e2e` - e2e specs in `__test__/e2e/**/*.e2e-spec.ts` through `vitest.config.e2e.ts`.
- Single test: `npx vitest run __test__/unit/auth/prisma-refresh-token.store.spec.ts`; single e2e: `npx vitest run --config ./vitest.config.e2e.ts __test__/e2e/app.e2e-spec.ts`.
- Typecheck (no npm script): `npx tsc --noEmit -p tsconfig.json`.

## Database

- The app and tests need a live PostgreSQL at `DATABASE_URL` (loaded from `.env`). Even the "unit" suite connects - `npm test` is not hermetic.
- There is no `prisma/migrations`; versioned schema SQL lives in `docs/db/V*.sql` and is applied in order. Don't run `prisma migrate` without checking.
- `prisma7.config.ts` is the Prisma config (unusual name, but Prisma discovers it). It loads `.env`.
- `PrismaService` uses the `@prisma/adapter-pg` driver adapter and reads `process.env.DATABASE_URL` directly; its `dotenv/config` import is load-bearing.
- Import Prisma types from `src/prisma/generated/client.js`, never `@prisma/client`. Regenerate after editing `prisma/schema.prisma`.
- Models keep snake_case table/column names; repositories map them to camelCase domain types (see `src/auth/users.repository.ts`).
- Some DB rules (e.g. the unique index on `lower(email)`) can't be expressed in Prisma; the code normalizes emails and turns `P2002` into `409 Conflict`.

## Structure

- `src/main.ts` boots; `src/app.config.ts` sets the `/api` prefix and cookie parsing; `src/app.module.ts` imports `ConfigModule` (Zod env validation in `src/config/env.ts`), `AuthenticationModule`, the global `PrismaModule` and `AuthModule`, and registers the global `StandardSchemaValidationPipe` and `ApiExceptionFilter`.
- Add new env vars to `src/config/env.ts` and `.env.example`; missing or invalid env fails at startup.
- Validation is Zod via `@Body({ schema })` - no class-validator or DTO classes. Errors always return `{ statusCode, error, message }`, where `message` may be `string[]`.
- Auth uses HttpOnly `access_token`/`refresh_token` cookies, not `Authorization: Bearer`. The auth guard is global: mark open routes `@Public()`. `@CurrentUser()` is typed through the `AuthenticationTypes` augmentation in `src/auth/auth.types.ts`.
- `docs/api/openapi.yml` is the full target API contract, but only auth is implemented (`src/auth`). Don't assume exercises/workouts/sets/progress endpoints exist.

## Conventions

- ESM (`"type": "module"`, NodeNext): relative imports end in `.js`; there is no `__dirname` (use `import.meta.dirname`).
- Vitest globals are enabled - use `describe`/`it`/`expect` without imports; mocks are `vi.fn()`.
- Prettier: single quotes, trailing commas. TypeScript is strict.
- Tests live under `__test__/`: unit tests in `__test__/unit/` (mirroring `src/`, named `*.spec.ts`) and e2e tests in `__test__/e2e/` (`*.e2e-spec.ts`). E2E must call `configureApp(app)` and should use unique data prefixes plus `afterAll` cleanup, like `__test__/e2e/app.e2e-spec.ts`.
- NestJS here is v12 and may be newer than you know. The installed skills under `.agents/skills` (NestJS, Prisma; pinned by `skills-lock.json`) are the best reference; `npx @nestjs/skills add --agent agents` updates them.
