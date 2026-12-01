DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'platform_admin') THEN
    CREATE ROLE platform_admin NOLOGIN BYPASSRLS;
  END IF;
END;
$$;

ALTER TABLE users
  ALTER COLUMN tenant_id DROP NOT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS access_revoked_at TIMESTAMPTZ;

ALTER TABLE users
  ADD CONSTRAINT users_platform_tenant_check
  CHECK (tenant_id IS NOT NULL OR role = 'SUPER_ADMIN');

ALTER TABLE auth_credentials
  ALTER COLUMN tenant_id DROP NOT NULL;

ALTER TABLE refresh_sessions
  ALTER COLUMN tenant_id DROP NOT NULL;

ALTER TABLE audit_events
  ALTER COLUMN tenant_id DROP NOT NULL;

GRANT USAGE ON SCHEMA public TO platform_admin;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO platform_admin;
GRANT INSERT, UPDATE ON users, auth_credentials, refresh_sessions, audit_events TO platform_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO platform_admin;

DO $$
BEGIN
  EXECUTE format('GRANT platform_admin TO %I', current_user);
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
    JOIN public.users u
      ON u.id = c.user_id
     AND c.tenant_id IS NOT DISTINCT FROM u.tenant_id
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

CREATE OR REPLACE FUNCTION validate_access_token(
  p_user_id UUID,
  p_tenant_id UUID,
  p_issued_at BIGINT
)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.users
     WHERE id = p_user_id
       AND tenant_id IS NOT DISTINCT FROM p_tenant_id
       AND status = 'ACTIVE'
       AND (
         access_revoked_at IS NULL
         OR to_timestamp(p_issued_at) >= access_revoked_at
       )
  );
$$;

ALTER FUNCTION validate_access_token(UUID, UUID, BIGINT) OWNER TO auth_lookup_owner;
REVOKE ALL ON FUNCTION validate_access_token(UUID, UUID, BIGINT) FROM PUBLIC;

DO $$
BEGIN
  EXECUTE format(
    'GRANT EXECUTE ON FUNCTION validate_access_token(UUID, UUID, BIGINT) TO %I',
    current_user
  );
END;
$$;