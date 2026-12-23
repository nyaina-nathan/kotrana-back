-- Workout duration in whole minutes, v5
BEGIN;

ALTER TABLE workouts
    ADD COLUMN IF NOT EXISTS duration_minutes INT NOT NULL DEFAULT 0;

WITH computed AS (
    SELECT id,
           GREATEST(
               0,
               ROUND(EXTRACT(EPOCH FROM (finished_at - performed_at)) / 60)
           )::INT AS duration_minutes
    FROM workouts
    WHERE finished_at IS NOT NULL
)
UPDATE workouts AS w
SET duration_minutes = c.duration_minutes
FROM computed AS c
WHERE w.id = c.id
  AND w.duration_minutes = 0;

ALTER TABLE workouts
    DROP CONSTRAINT IF EXISTS workouts_duration_minutes_check;
ALTER TABLE workouts
    ADD CONSTRAINT workouts_duration_minutes_check
        CHECK (duration_minutes >= 0);

COMMIT;
