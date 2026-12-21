-- Auth refresh-token families, v2
BEGIN;

-- Keep the case-insensitive email uniqueness in place for databases created
-- before the constraint was added.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));

ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS family_id TEXT,
    ADD COLUMN IF NOT EXISTS family_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS claims JSONB;

UPDATE refresh_tokens
SET family_id = id::text
WHERE family_id IS NULL;

UPDATE refresh_tokens
SET family_expires_at = expires_at
WHERE family_expires_at IS NULL;

ALTER TABLE refresh_tokens
    ALTER COLUMN family_id SET NOT NULL,
    ALTER COLUMN family_expires_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS refresh_tokens_family_idx
    ON refresh_tokens (family_id);

COMMIT;
