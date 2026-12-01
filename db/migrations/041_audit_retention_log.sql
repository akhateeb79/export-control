-- Slice 16 retention warning evidence.
-- Retention is warning-only; no records are deleted by this migration or job.

BEGIN;

CREATE TABLE IF NOT EXISTS audit_retention_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  table_name TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  oldest_record_at TIMESTAMPTZ,
  retention_policy_years INTEGER NOT NULL DEFAULT 5,
  warning_threshold_days INTEGER NOT NULL DEFAULT 90,
  approaching_deletion BOOLEAN NOT NULL DEFAULT FALSE,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_retention_log_tenant_checked
  ON audit_retention_log (tenant_id, checked_at DESC);

CREATE INDEX IF NOT EXISTS audit_retention_log_warnings
  ON audit_retention_log (approaching_deletion, checked_at DESC)
  WHERE approaching_deletion = TRUE;

ALTER TABLE audit_retention_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_retention_log FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_retention_log_super_admin_read ON audit_retention_log;
CREATE POLICY audit_retention_log_super_admin_read ON audit_retention_log
  FOR SELECT
  USING (current_setting('app.user_role', true) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS audit_retention_log_super_admin_insert ON audit_retention_log;
CREATE POLICY audit_retention_log_super_admin_insert ON audit_retention_log
  FOR INSERT
  WITH CHECK (current_setting('app.user_role', true) = 'SUPER_ADMIN');

GRANT SELECT, INSERT ON audit_retention_log TO platform_admin;

INSERT INTO notification_rules (
  event_code, recipient_rule, channels, template_key, is_urgent
)
SELECT 'RETENTION_WARNING', 'ROLE:COMPLIANCE_ADMIN', ARRAY['IN_APP'], 'retention.warning', TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM notification_rules
   WHERE event_code = 'RETENTION_WARNING'
     AND recipient_rule = 'ROLE:COMPLIANCE_ADMIN'
);

INSERT INTO messages (message_key, locale, content)
VALUES (
  'retention.warning',
  'en',
  'A retained compliance record is approaching its five-year retention boundary. Review the retention evidence before any regulatory submission.'
)
ON CONFLICT (message_key, locale) DO NOTHING;

COMMIT;