-- Track the unit each set's weight was entered in, v7
BEGIN;

ALTER TABLE sets
    ADD COLUMN IF NOT EXISTS weight_unit TEXT NOT NULL DEFAULT 'kg'
        CHECK (weight_unit IN ('kg', 'lbs'));

-- Three decimal places in kg preserve two decimal places when entered in lbs.
ALTER TABLE sets
    ALTER COLUMN weight_kg TYPE NUMERIC(6,3);

COMMIT;
