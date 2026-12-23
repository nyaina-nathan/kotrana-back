-- Exercise library and user-selected exercises, v9.
-- This is a destructive development migration: the old built-in/custom
-- exercise model is removed and exercise-related data is cleared.
BEGIN;

CREATE TABLE library_exercises (
    id                TEXT PRIMARY KEY CHECK (length(trim(id)) > 0),
    name              TEXT NOT NULL CHECK (length(trim(name)) > 0),
    force             TEXT,
    level             TEXT,
    mechanic          TEXT,
    equipment         TEXT,
    primary_muscles   TEXT[] NOT NULL DEFAULT '{}',
    secondary_muscles TEXT[] NOT NULL DEFAULT '{}',
    instructions      TEXT[] NOT NULL DEFAULT '{}',
    category          TEXT,
    images            TEXT[] NOT NULL DEFAULT '{}'
);

CREATE INDEX library_exercises_name_lower_idx
    ON library_exercises (lower(name));
CREATE INDEX library_exercises_equipment_idx
    ON library_exercises (equipment);
CREATE INDEX library_exercises_primary_muscles_idx
    ON library_exercises USING GIN (primary_muscles);

-- Clear the old exercise model and everything that references it. All of this
-- is development data; clients must reset their local SQLite state and cursor.
TRUNCATE TABLE sets, workouts, sync_changes, exercises, splits, body_weights;

ALTER TABLE exercises
    ADD COLUMN library_exercise_id TEXT NOT NULL,
    ALTER COLUMN user_id SET NOT NULL,
    ALTER COLUMN tracking_type SET DEFAULT 'reps';

ALTER TABLE exercises
    ADD CONSTRAINT exercises_library_exercise_id_fkey
    FOREIGN KEY (library_exercise_id)
    REFERENCES library_exercises(id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION;

DROP INDEX IF EXISTS exercises_owner_name_key;

CREATE UNIQUE INDEX exercises_user_library_key
    ON exercises (user_id, library_exercise_id);
CREATE INDEX exercises_library_idx
    ON exercises (library_exercise_id);

COMMIT;
