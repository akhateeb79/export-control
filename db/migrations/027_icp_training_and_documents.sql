-- ICP training and controlled document records.

BEGIN;

CREATE TABLE icp_training_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  staff_record_id UUID NOT NULL REFERENCES icp_staff_records(id),
  training_type TEXT NOT NULL
    CHECK (training_type IN ('INDUCTION', 'ANNUAL', 'REGULATORY_UPDATE', 'EXTERNAL', 'BAFA_EVENT')),
  topic TEXT NOT NULL,
  provider TEXT,
  completed_date DATE NOT NULL,
  certificate_stored BOOLEAN NOT NULL DEFAULT FALSE,
  certificate_doc_id UUID,
  expiry_date DATE,
  recorded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE icp_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  document_type TEXT NOT NULL
    CHECK (document_type IN ('PROCESS_MANUAL', 'ORG_CHART', 'COMMITMENT_LETTER',
                             'RISK_METHODOLOGY', 'TRAINING_CERT', 'POLICY',
                             'ICP_AUDIT_REPORT', 'REGULATORY_SUBMISSION', 'OTHER')),
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('CURRENT', 'SUPERSEDED', 'DRAFT')),
  title TEXT NOT NULL,
  file_path TEXT,
  file_size_bytes BIGINT,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  effective_date DATE,
  superseded_date DATE,
  superseded_by_doc_id UUID REFERENCES icp_documents(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE icp_training_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_training_records FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_training_records_tenant_isolation ON icp_training_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

ALTER TABLE icp_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_documents_tenant_isolation ON icp_documents
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMIT;