-- Anonymous ICP whistleblower channel with privileged tenant-scoped review.

BEGIN;

CREATE TABLE icp_whistleblower_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  category TEXT NOT NULL
    CHECK (category IN ('SANCTIONS_CONCERN', 'CLASSIFICATION_CONCERN',
                        'PROCEDURE_VIOLATION', 'STAFF_CONDUCT', 'OTHER')),
  description TEXT NOT NULL,
  is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'CLOSED')),
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  resolution_notes TEXT
);

ALTER TABLE icp_whistleblower_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_whistleblower_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_whistleblower_select ON icp_whistleblower_reports
  FOR SELECT
  USING (
    current_setting('app.user_role', true) IN ('COMPLIANCE_ADMIN', 'SUPER_ADMIN')
    AND tenant_id = current_setting('app.tenant_id', true)::uuid
  );
CREATE POLICY icp_whistleblower_insert ON icp_whistleblower_reports
  FOR INSERT
  WITH CHECK (tenant_id IS NOT NULL);
CREATE POLICY icp_whistleblower_update ON icp_whistleblower_reports
  FOR UPDATE
  USING (
    current_setting('app.user_role', true) IN ('COMPLIANCE_ADMIN', 'SUPER_ADMIN')
    AND tenant_id = current_setting('app.tenant_id', true)::uuid
  )
  WITH CHECK (
    current_setting('app.user_role', true) IN ('COMPLIANCE_ADMIN', 'SUPER_ADMIN')
    AND tenant_id = current_setting('app.tenant_id', true)::uuid
  );

COMMIT;