ALTER TABLE users
  ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_status_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'));
  END IF;
END;
$$;

ALTER TABLE case_documents
  ADD COLUMN IF NOT EXISTS mime_type TEXT,
  ADD COLUMN IF NOT EXISTS size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS content BYTEA,
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS user_setup_tokens (
  id            UUID PRIMARY KEY,
  tenant_id     UUID NOT NULL REFERENCES tenants(id),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    CHAR(64) NOT NULL UNIQUE,
  expires_at    TIMESTAMPTZ NOT NULL,
  used_at       TIMESTAMPTZ,
  created_by    UUID NOT NULL REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_setup_tokens_user
  ON user_setup_tokens (tenant_id, user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS api_client_keys (
  id            UUID PRIMARY KEY,
  tenant_id     UUID NOT NULL REFERENCES tenants(id),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_hash      CHAR(64) NOT NULL UNIQUE,
  key_prefix    VARCHAR(20) NOT NULL,
  created_by    UUID NOT NULL REFERENCES users(id),
  expires_at    TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ,
  last_used_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_client_keys_user
  ON api_client_keys (tenant_id, user_id, created_at DESC);

ALTER TABLE user_setup_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_setup_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON user_setup_tokens;
CREATE POLICY tenant_isolation ON user_setup_tokens
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

ALTER TABLE api_client_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_client_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON api_client_keys;
CREATE POLICY tenant_isolation ON api_client_keys
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

GRANT SELECT ON users, tenant_subscriptions, user_setup_tokens, api_client_keys
  TO auth_lookup_owner;

CREATE OR REPLACE FUNCTION lookup_user_setup_token(p_token_hash TEXT)
RETURNS TABLE (
  token_id UUID,
  user_id UUID,
  tenant_id UUID,
  email TEXT,
  role VARCHAR(32),
  expires_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT t.id, u.id, u.tenant_id, u.email, u.role, t.expires_at
    FROM public.user_setup_tokens t
    JOIN public.users u ON u.id = t.user_id AND u.tenant_id = t.tenant_id
   WHERE t.token_hash = p_token_hash
     AND t.used_at IS NULL
     AND t.expires_at > now()
   LIMIT 1;
$$;
ALTER FUNCTION lookup_user_setup_token(TEXT) OWNER TO auth_lookup_owner;
REVOKE ALL ON FUNCTION lookup_user_setup_token(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION lookup_api_client_key(p_key_hash TEXT)
RETURNS TABLE (
  key_id UUID,
  user_id UUID,
  tenant_id UUID,
  role VARCHAR(32),
  plan_code VARCHAR(24)
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT k.id, u.id, u.tenant_id, u.role, subscription.plan_code
    FROM public.api_client_keys k
    JOIN public.users u ON u.id = k.user_id AND u.tenant_id = k.tenant_id
    JOIN LATERAL (
      SELECT s.plan_code
        FROM public.tenant_subscriptions s
       WHERE s.tenant_id = u.tenant_id
         AND s.status = 'ACTIVE'
         AND s.period_end >= CURRENT_DATE
       ORDER BY s.period_end DESC
       LIMIT 1
    ) subscription ON TRUE
   WHERE k.key_hash = p_key_hash
     AND k.revoked_at IS NULL
     AND (k.expires_at IS NULL OR k.expires_at > now())
     AND u.status = 'ACTIVE'
     AND u.role = 'API_CLIENT'
   LIMIT 1;
$$;
ALTER FUNCTION lookup_api_client_key(TEXT) OWNER TO auth_lookup_owner;
REVOKE ALL ON FUNCTION lookup_api_client_key(TEXT) FROM PUBLIC;

DO $$
BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION lookup_user_setup_token(TEXT) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION lookup_api_client_key(TEXT) TO %I', current_user);
END;
$$;

CREATE OR REPLACE FUNCTION lookup_auth_credential(p_email TEXT)
RETURNS TABLE (
  user_id UUID,
  tenant_id UUID,
  email TEXT,
  password_hash TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT c.user_id, c.tenant_id, c.email, c.password_hash
    FROM public.auth_credentials c
    JOIN public.users u ON u.id = c.user_id AND u.tenant_id = c.tenant_id
   WHERE c.email = lower(trim(p_email))
     AND u.status = 'ACTIVE'
   LIMIT 1;
$$;
ALTER FUNCTION lookup_auth_credential(TEXT) OWNER TO auth_lookup_owner;
REVOKE ALL ON FUNCTION lookup_auth_credential(TEXT) FROM PUBLIC;

DO $$
BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION lookup_auth_credential(TEXT) TO %I', current_user);
END;
$$;