-- Standalone, additive Stage A migration. Apply only to an explicitly approved DB.
-- Not registered in the blanket migration runner: unrelated migrations must not run.
BEGIN;
CREATE TABLE IF NOT EXISTS mobile_auth_sessions (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES mobile_auth_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_version INTEGER NOT NULL,
  refresh_hash TEXT NOT NULL UNIQUE CHECK (length(refresh_hash) = 64),
  rotation_hash TEXT,
  successor_id UUID REFERENCES mobile_auth_sessions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS mobile_auth_sessions_family ON mobile_auth_sessions(session_id);
CREATE INDEX IF NOT EXISTS mobile_auth_sessions_expiry ON mobile_auth_sessions(expires_at);
COMMIT;
