-- Body weight history, v8
BEGIN;

CREATE TABLE body_weights (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    weight_kg   NUMERIC(6,3) NOT NULL CHECK (weight_kg > 0),
    measured_on DATE NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX body_weights_user_measured_idx
    ON body_weights (user_id, measured_on DESC, created_at DESC);

COMMIT;
