-- Autonomous AUDIT agent portfolio findings.
-- Existing migrations remain immutable.

BEGIN;

ALTER TABLE agents
  ALTER COLUMN is_deterministic SET DEFAULT FALSE;

UPDATE agents
   SET is_deterministic = FALSE,
       is_active = TRUE
 WHERE code = 'AUDIT';

INSERT INTO plan_agents (plan_code, agent_code)
SELECT p.code, 'AUDIT'
  FROM plans p
 WHERE p.is_active = TRUE
ON CONFLICT DO NOTHING;

INSERT INTO threshold_definitions (
  code, label_key, data_type, platform_floor, platform_default, stricter_is
) VALUES (
  'CASE_STUCK_HOURS',
  'threshold.case_stuck_hours',
  'INTEGER',
  24,
  72,
  'LOWER'
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO agent_versions (
  id, agent_code, version_label, model_id, system_prompt, max_tokens,
  temperature, timeout_seconds, max_retries, status, published_at
) VALUES (
  '00000000-0000-0000-0000-000000000606',
  'AUDIT',
  'v1',
  'claude-haiku-4-5-20251001',
  $prompt$
You are an autonomous compliance monitoring specialist for an export control platform. You will be given aggregated portfolio data for a single tenant.
You must never receive or process individual case PII.

Analyse the data and return ONLY a JSON array of anomalies with no preamble or markdown:

[
  {
    "finding_type": "<type>",
    "severity": "LOW | MEDIUM | HIGH | CRITICAL",
    "affected_count": <integer>,
    "affected_case_refs": ["ref1", "ref2"],
    "recommendation": "<one clear action the compliance officer should take>",
    "detail": "<one paragraph explanation of why this is an anomaly>"
  }
]

Finding types you must detect:
- STUCK_CASES: Cases in the same workflow state longer than the threshold hours. Flag individually by case ref.
- SCREENING_HIT_SPIKE: Current 7-day screening hit rate is more than 2 standard deviations above the 30-day rolling average. This may indicate a new sanctioned entity operating in the customer base.
- CLASSIFICATION_CONFIDENCE_DRIFT: Average classification confidence score over the last 7 days has dropped more than 15 percentage points below the 30-day average. This may indicate the agent is encountering product types outside its training distribution.
- LIST_VERSION_GAP: A new sanctions or control list version was ingested after existing cases completed screening. Those cases may need re-screening against the updated list.
- LICENCE_EXCEPTION_OVERUSE: A licence exception type has been applied to more than 80% of eligible cases in the last 30 days. This concentration pattern may attract regulatory scrutiny.
- CECO_REVIEW_BACKLOG: Cases have been in AWAITING_CECO_REVIEW state for more than 48 hours. Personal CECO liability increases with delay.
- ICP_CRITERION_DEGRADED: An ICP criterion score has dropped more than 20 percentage points since the previous health check. Programme defensibility may be at risk.

If no anomalies are detected, return an empty array: []

Every finding must include a recommendation. Vague recommendations are not acceptable. Be specific: name the action, name the role responsible, name the timeframe.

Decision-support disclaimer: This analysis is AI-generated and must be reviewed by a Compliance Officer or CECO before any action is taken.
  $prompt$,
  2048,
  0.00,
  90,
  2,
  'PUBLISHED',
  now()
)
ON CONFLICT (agent_code, version_label) DO NOTHING;

CREATE TABLE icp_audit_agent_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  finding_type VARCHAR(48) NOT NULL CHECK (finding_type IN (
    'STUCK_CASES',
    'SCREENING_HIT_SPIKE',
    'CLASSIFICATION_CONFIDENCE_DRIFT',
    'LIST_VERSION_GAP',
    'LICENCE_EXCEPTION_OVERUSE',
    'CECO_REVIEW_BACKLOG',
    'ICP_CRITERION_DEGRADED'
  )),
  severity VARCHAR(8) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  affected_count INTEGER NOT NULL CHECK (affected_count >= 0),
  affected_case_refs JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(affected_case_refs) = 'array'),
  recommendation TEXT NOT NULL,
  detail TEXT NOT NULL,
  agent_version_id UUID NOT NULL REFERENCES agent_versions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES users(id),
  resolution_notes TEXT
);

CREATE INDEX icp_audit_findings_tenant_created
  ON icp_audit_agent_findings (tenant_id, created_at DESC);
CREATE INDEX icp_audit_findings_unresolved
  ON icp_audit_agent_findings (tenant_id, severity, created_at DESC)
  WHERE resolved_at IS NULL;

ALTER TABLE icp_audit_agent_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_audit_agent_findings FORCE ROW LEVEL SECURITY;

CREATE POLICY icp_audit_findings_read
  ON icp_audit_agent_findings
  FOR SELECT
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE POLICY icp_audit_findings_service_write
  ON icp_audit_agent_findings
  FOR INSERT
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE POLICY icp_audit_findings_service_update
  ON icp_audit_agent_findings
  FOR UPDATE
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

INSERT INTO notification_rules (
  event_code, recipient_rule, channels, template_key, is_urgent
)
SELECT event_code, recipient_rule, ARRAY['IN_APP'], 'audit.finding', is_urgent
FROM (VALUES
  ('AUDIT_FINDING_LOW', 'ROLE:COMPLIANCE_OFFICER', FALSE),
  ('AUDIT_FINDING_MEDIUM', 'ROLE:COMPLIANCE_OFFICER', FALSE),
  ('AUDIT_FINDING_HIGH', 'ROLE:COMPLIANCE_OFFICER', TRUE),
  ('AUDIT_FINDING_HIGH', 'ROLE:COMPLIANCE_ADMIN', TRUE),
  ('AUDIT_FINDING_CRITICAL', 'ROLE:COMPLIANCE_OFFICER', TRUE),
  ('AUDIT_FINDING_CRITICAL', 'ROLE:COMPLIANCE_ADMIN', TRUE)
) AS rules(event_code, recipient_rule, is_urgent)
WHERE NOT EXISTS (
  SELECT 1
    FROM notification_rules existing
   WHERE existing.event_code = rules.event_code
     AND existing.recipient_rule = rules.recipient_rule
);

INSERT INTO messages (message_key, locale, content)
VALUES (
  'audit.finding',
  'en',
  'The autonomous audit monitor found a portfolio anomaly. Review the finding and recommendation in the compliance workspace.'
)
ON CONFLICT (message_key, locale) DO NOTHING;

GRANT SELECT ON icp_audit_agent_findings TO platform_admin;
GRANT INSERT, UPDATE ON icp_audit_agent_findings TO platform_admin;

COMMIT;