-- Persistent connection metadata for the live case monitor.
-- Additive only; audit notifications remain emitted in the audit transaction.

BEGIN;

CREATE TABLE IF NOT EXISTS case_monitor_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  case_id UUID NOT NULL REFERENCES compliance_cases(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  disconnected_at TIMESTAMPTZ,
  client_id TEXT NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_case_monitor_sessions_case
  ON case_monitor_sessions (tenant_id, case_id, connected_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_monitor_sessions_active
  ON case_monitor_sessions (tenant_id, case_id)
  WHERE disconnected_at IS NULL;

ALTER TABLE case_monitor_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_monitor_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS case_monitor_sessions_tenant_isolation ON case_monitor_sessions;
CREATE POLICY case_monitor_sessions_tenant_isolation
  ON case_monitor_sessions
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

GRANT SELECT, INSERT, UPDATE ON case_monitor_sessions TO platform_admin;

COMMIT;