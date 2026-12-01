BEGIN;

CREATE TABLE IF NOT EXISTS notification_rate_limits (
  tenant_id       UUID REFERENCES tenants(id),
  event_type      VARCHAR(64) NOT NULL,
  last_sent_at    TIMESTAMPTZ,
  sent_count_today INTEGER NOT NULL DEFAULT 0 CHECK (sent_count_today >= 0),
  UNIQUE (tenant_id, event_type)
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_rate_limits_global_event
  ON notification_rate_limits (event_type)
  WHERE tenant_id IS NULL;

CREATE INDEX IF NOT EXISTS notification_rate_limits_tenant_event
  ON notification_rate_limits (tenant_id, event_type);

INSERT INTO notification_rules (
  event_code, recipient_rule, channels, template_key, is_urgent, is_active
)
SELECT 'AUDIT_FINDING_DAILY_DIGEST', 'ROLE:SUPER_ADMIN', ARRAY['EMAIL'], 'audit.finding.digest', TRUE, TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM notification_rules
   WHERE event_code = 'AUDIT_FINDING_DAILY_DIGEST'
     AND recipient_rule = 'ROLE:SUPER_ADMIN'
);

UPDATE notification_rules
   SET channels = ARRAY['IN_APP'], is_active = TRUE
 WHERE event_code IN ('AUDIT_FINDING_LOW', 'AUDIT_FINDING_MEDIUM');

UPDATE notification_rules
   SET channels = ARRAY['IN_APP', 'EMAIL'], is_active = TRUE
 WHERE event_code IN ('AUDIT_FINDING_HIGH', 'AUDIT_FINDING_CRITICAL');

COMMIT;