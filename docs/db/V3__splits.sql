-- Weekly workout splits, v3
BEGIN;

CREATE TABLE splits (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    days       JSONB NOT NULL,
    is_active  BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX splits_user_idx ON splits (user_id);
CREATE UNIQUE INDEX splits_active_user_key ON splits (user_id) WHERE is_active;

COMMIT;
