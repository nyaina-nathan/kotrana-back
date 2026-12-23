-- Split names, v4
BEGIN;

ALTER TABLE splits
    ADD COLUMN IF NOT EXISTS name TEXT;

-- Backfill existing splits with per-user unique defaults so the unique index
-- below can be created safely.
WITH numbered AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at, id) AS rn
    FROM splits
    WHERE name IS NULL
)
UPDATE splits AS s
SET name = CASE
               WHEN n.rn = 1 THEN 'My split'
               ELSE 'My split ' || n.rn
           END
FROM numbered AS n
WHERE s.id = n.id;

ALTER TABLE splits
    ALTER COLUMN name SET NOT NULL;

ALTER TABLE splits
    DROP CONSTRAINT IF EXISTS splits_name_length_check;
ALTER TABLE splits
    ADD CONSTRAINT splits_name_length_check
        CHECK (char_length(btrim(name)) BETWEEN 1 AND 60);

CREATE UNIQUE INDEX IF NOT EXISTS splits_user_name_key
    ON splits (user_id, lower(name));

COMMIT;
