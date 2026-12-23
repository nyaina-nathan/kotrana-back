-- Offline sync support (soft deletes and change log), v6
BEGIN;

ALTER TABLE workouts
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE sets
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Two devices may assign the same position to a set offline.
ALTER TABLE sets DROP CONSTRAINT IF EXISTS sets_workout_id_position_key;
CREATE INDEX IF NOT EXISTS sets_workout_position_idx
    ON sets (workout_id, position);

ALTER TABLE splits
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Ignore soft-deleted splits when enforcing case-insensitive name uniqueness.
DROP INDEX IF EXISTS splits_user_name_key;
CREATE UNIQUE INDEX splits_user_name_key
    ON splits (user_id, lower(name)) WHERE deleted_at IS NULL;

ALTER TABLE exercises
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS sync_changes (
    seq        BIGSERIAL PRIMARY KEY,
    user_id    UUID REFERENCES users(id) ON DELETE CASCADE, -- NULL = broadcast (built-ins)
    entity     TEXT NOT NULL,   -- 'exercise' | 'split' | 'workout' | 'set'
    entity_id  UUID NOT NULL,
    op         TEXT NOT NULL,   -- 'upsert' | 'delete'
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sync_changes_user_seq_idx
    ON sync_changes (user_id, seq);

-- Backfill change-log entries for data that existed before sync was added so
-- a new device joining an existing account receives the full dataset.
INSERT INTO sync_changes (user_id, entity, entity_id, op)
SELECT user_id, 'exercise', id, 'upsert' FROM exercises WHERE user_id IS NOT NULL;

INSERT INTO sync_changes (user_id, entity, entity_id, op)
SELECT user_id, 'split', id, 'upsert' FROM splits;

INSERT INTO sync_changes (user_id, entity, entity_id, op)
SELECT user_id, 'workout', id, 'upsert' FROM workouts;

INSERT INTO sync_changes (user_id, entity, entity_id, op)
SELECT w.user_id, 'set', s.id, 'upsert'
FROM sets s
JOIN workouts w ON w.id = s.workout_id;

COMMIT;
