-- 002: login sessions (refresh tokens)
BEGIN;

CREATE TABLE refresh_tokens (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id),
  token_hash     TEXT NOT NULL UNIQUE,   -- SHA-256 of the token, never the token itself
  family_id      UUID NOT NULL,          -- all tokens that come from one login
  expires_at     TIMESTAMPTZ NOT NULL,
  revoked_at     TIMESTAMPTZ,
  revoke_reason  TEXT CHECK (revoke_reason IN ('rotated','logout','reuse_detected')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_user   ON refresh_tokens (user_id);
CREATE INDEX idx_refresh_tokens_family ON refresh_tokens (family_id);

INSERT INTO schema_migrations (version) VALUES ('002_auth_sessions');
COMMIT;