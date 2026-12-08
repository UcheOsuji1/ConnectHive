BEGIN;
CREATE TABLE IF NOT EXISTS mobile_apple_used_nonces (
  nonce_hash TEXT PRIMARY KEY CHECK (length(nonce_hash) = 64),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mobile_apple_nonces_expiry ON mobile_apple_used_nonces(expires_at);
COMMIT;
