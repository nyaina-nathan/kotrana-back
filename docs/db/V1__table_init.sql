-- Active: 1793448977537@@127.0.0.1@5432@kotrana
-- Exercise tracker, v1 (PostgreSQL 15+)
BEGIN;

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    display_name  TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE refresh_tokens (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

CREATE TYPE tracking_type AS ENUM ('reps', 'duration');

-- user_id NULL = built-in exercise, visible to everyone
CREATE TABLE exercises (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID REFERENCES users(id) ON DELETE CASCADE,
    name          TEXT NOT NULL CHECK (length(trim(name)) > 0),
    tracking_type tracking_type NOT NULL,
    archived_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX exercises_owner_name_key
    ON exercises (user_id, lower(name)) NULLS NOT DISTINCT;

CREATE TABLE workouts (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    performed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    notes        TEXT
);
CREATE INDEX workouts_user_date_idx ON workouts (user_id, performed_at DESC);

CREATE TABLE sets (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_id       UUID NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    exercise_id      UUID NOT NULL REFERENCES exercises(id),
    position         INT NOT NULL CHECK (position > 0),
    reps             INT CHECK (reps > 0),
    duration_seconds INT CHECK (duration_seconds > 0),
    weight_kg        NUMERIC(5,2) CHECK (weight_kg >= 0), -- per dumbbell
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(reps, duration_seconds) = 1),
    UNIQUE (workout_id, position)
);
CREATE INDEX sets_exercise_idx ON sets (exercise_id, workout_id);

INSERT INTO exercises (name, tracking_type) VALUES
    ('Push-up', 'reps'), ('Incline push-up', 'reps'), ('Decline push-up', 'reps'),
    ('Squat', 'reps'), ('Lunge', 'reps'), ('Plank', 'duration'),
    ('Dumbbell floor press', 'reps'), ('Dumbbell row', 'reps'),
    ('Dumbbell shoulder press', 'reps'), ('Dumbbell curl', 'reps');

COMMIT;