-- ICP audit records and corrective action tracking.

BEGIN;

CREATE TABLE icp_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  audit_type TEXT NOT NULL CHECK (audit_type IN ('PROCESS_RELATED', 'SYSTEM_RELATED')),
  audit_scope TEXT,
  conducted_by UUID REFERENCES users(id),
  conducted_by_name TEXT,
  conducted_date DATE NOT NULL,
  findings_summary TEXT,
  overall_result TEXT
    CHECK (overall_result IN ('SATISFACTORY', 'MINOR_ISSUES', 'MAJOR_ISSUES', 'UNSATISFACTORY')),
  criteria_scores JSONB,
  next_audit_due DATE,
  report_doc_id UUID REFERENCES icp_documents(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE icp_corrective_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  audit_log_id UUID NOT NULL REFERENCES icp_audit_logs(id),
  finding_description TEXT NOT NULL,
  criterion_reference INTEGER CHECK (criterion_reference BETWEEN 1 AND 9),
  severity TEXT NOT NULL CHECK (severity IN ('MINOR', 'MAJOR', 'CRITICAL')),
  assigned_to UUID NOT NULL REFERENCES users(id),
  assigned_by UUID NOT NULL REFERENCES users(id),
  due_date DATE NOT NULL,
  resolved_date DATE,
  resolution_description TEXT,
  effectiveness_assessment TEXT,
  effectiveness_confirmed_by UUID REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE icp_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_audit_logs_tenant_isolation ON icp_audit_logs
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

ALTER TABLE icp_corrective_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_corrective_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_corrective_actions_tenant_isolation ON icp_corrective_actions
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMIT;