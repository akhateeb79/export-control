DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'platform_admin') THEN
    CREATE ROLE platform_admin NOLOGIN BYPASSRLS;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO platform_admin;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO platform_admin;

GRANT INSERT, UPDATE ON
  tenants,
  tenant_thresholds,
  tenant_subscriptions,
  users,
  refresh_sessions,
  api_client_keys,
  audit_events,
  embargo_programs,
  agent_versions,
  licence_exceptions,
  licence_exception_conditions,
  threshold_definitions,
  lookup_values,
  notification_rules
TO platform_admin;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO platform_admin;

DO $$
BEGIN
  EXECUTE format('GRANT platform_admin TO %I', current_user);
END;
$$;