ALTER TABLE users
  ADD COLUMN IF NOT EXISTS access_revoked_at TIMESTAMPTZ;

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
       AND tenant_id = p_tenant_id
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