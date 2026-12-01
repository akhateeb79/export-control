-- Recommended compliance actions generated from case and portfolio evidence.
-- Additive only; existing case and ICP tables remain unchanged.

BEGIN;

CREATE TABLE IF NOT EXISTS case_recommended_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  case_id UUID REFERENCES compliance_cases(id) ON DELETE CASCADE,
  urgency TEXT NOT NULL CHECK (urgency IN ('IMMEDIATE', 'FOLLOW_UP', 'PROGRAMME')),
  category TEXT NOT NULL CHECK (category IN (
    'LEGAL', 'SCREENING', 'CLASSIFICATION', 'END_USER', 'END_USE',
    'DOCUMENTATION', 'CECO_REVIEW', 'LICENCE', 'TRAINING',
    'PROGRAMME', 'WORKFLOW', 'CALIBRATION'
  )),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  responsible_role TEXT NOT NULL CHECK (responsible_role IN (
    'CECO', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'SUPER_ADMIN'
  )),
  deadline_hours INTEGER,
  deadline_at TIMESTAMPTZ,
  trigger_rule TEXT NOT NULL,
  trigger_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  icp_criterion INTEGER CHECK (icp_criterion BETWEEN 1 AND 9),
  auto_create_corrective_action BOOLEAN NOT NULL DEFAULT FALSE,
  corrective_action_id UUID REFERENCES icp_corrective_actions(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN (
    'OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED',
    'ESCALATED', 'AUTO_CREATED_ICP'
  )),
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  dismissed_reason TEXT,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  generated_by_rule TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_case_recommended_actions_case
  ON case_recommended_actions (tenant_id, case_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_recommended_actions_status
  ON case_recommended_actions (tenant_id, status, urgency, deadline_at);
CREATE INDEX IF NOT EXISTS idx_case_recommended_actions_urgency
  ON case_recommended_actions (tenant_id, urgency, deadline_at);
CREATE INDEX IF NOT EXISTS idx_case_recommended_actions_deadline
  ON case_recommended_actions (deadline_at)
  WHERE status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED');
CREATE UNIQUE INDEX IF NOT EXISTS uq_case_recommended_actions_rule_scope
  ON case_recommended_actions (
    tenant_id,
    COALESCE(case_id, '00000000-0000-0000-0000-000000000000'::uuid),
    generated_by_rule
  );

ALTER TABLE case_recommended_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_recommended_actions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS case_recommended_actions_tenant_isolation ON case_recommended_actions;
CREATE POLICY case_recommended_actions_tenant_isolation
  ON case_recommended_actions
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

INSERT INTO notification_rules (
  event_code, recipient_rule, channels, template_key, is_urgent, is_active
)
SELECT
  'RECOMMENDED_ACTION_IMMEDIATE',
  'ROLE:COMPLIANCE_ADMIN',
  ARRAY['IN_APP', 'EMAIL'],
  'recommended.actions.immediate',
  TRUE,
  TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM notification_rules
   WHERE event_code = 'RECOMMENDED_ACTION_IMMEDIATE'
);

GRANT SELECT, INSERT, UPDATE ON case_recommended_actions TO platform_admin;

COMMIT;