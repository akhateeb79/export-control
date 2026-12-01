-- Slice 16 regulator-facing report storage.
-- Existing migrations remain immutable; this migration is additive.

BEGIN;

CREATE TABLE IF NOT EXISTS compliance_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  report_type VARCHAR(32) NOT NULL CHECK (report_type IN (
    'BAFA_ICP',
    'CASE_OUTCOMES',
    'SCREENING_HITS',
    'LICENCE_EXCEPTIONS',
    'CYCLE_TIME',
    'CROSS_TENANT_SUMMARY',
    'AGENT_PERFORMANCE',
    'PLATFORM_AUDIT'
  )),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  generated_by UUID NOT NULL REFERENCES users(id),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_json JSONB NOT NULL,
  pdf_path TEXT,
  agent_version_id UUID REFERENCES agent_versions(id)
);

CREATE INDEX IF NOT EXISTS compliance_reports_tenant_type_generated
  ON compliance_reports (tenant_id, report_type, generated_at DESC);

ALTER TABLE compliance_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_reports FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS compliance_reports_read ON compliance_reports;
CREATE POLICY compliance_reports_read ON compliance_reports
  FOR SELECT
  USING (
    current_setting('app.user_role', true) = 'SUPER_ADMIN'
    OR (
      tenant_id = current_setting('app.tenant_id', true)::uuid
      AND current_setting('app.user_role', true) IN ('COMPLIANCE_ADMIN', 'COMPLIANCE_OFFICER')
    )
  );

DROP POLICY IF EXISTS compliance_reports_insert ON compliance_reports;
CREATE POLICY compliance_reports_insert ON compliance_reports
  FOR INSERT
  WITH CHECK (
    current_setting('app.user_role', true) = 'SUPER_ADMIN'
    OR (
      tenant_id = current_setting('app.tenant_id', true)::uuid
      AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
    )
  );

DROP POLICY IF EXISTS compliance_reports_update ON compliance_reports;
CREATE POLICY compliance_reports_update ON compliance_reports
  FOR UPDATE
  USING (
    current_setting('app.user_role', true) = 'SUPER_ADMIN'
    OR (
      tenant_id = current_setting('app.tenant_id', true)::uuid
      AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
    )
  )
  WITH CHECK (
    current_setting('app.user_role', true) = 'SUPER_ADMIN'
    OR (
      tenant_id = current_setting('app.tenant_id', true)::uuid
      AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
    )
  );

GRANT SELECT, INSERT, UPDATE ON compliance_reports TO platform_admin;

COMMIT;