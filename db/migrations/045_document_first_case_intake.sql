-- Document-first case intake support.
-- Existing migrations and workflow records remain immutable.

BEGIN;

ALTER TABLE case_documents
  ADD COLUMN IF NOT EXISTS file_hash TEXT;

ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS invoice_number TEXT;

CREATE INDEX IF NOT EXISTS idx_case_documents_file_hash
  ON case_documents (tenant_id, file_hash)
  WHERE file_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_compliance_cases_invoice_number
  ON compliance_cases (tenant_id, invoice_number)
  WHERE invoice_number IS NOT NULL;

INSERT INTO workflow_states (code, label_key, is_terminal, is_editable)
VALUES ('SUBMITTED', 'workflow.state.submitted', FALSE, FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO workflow_transitions (
  from_state, to_state, required_role, guard_expression,
  requires_rationale, is_system_locked
) VALUES
  ('DRAFT', 'SUBMITTED', NULL, 'mandatory_fields_present', FALSE, FALSE),
  ('SUBMITTED', 'SCREENING', NULL, NULL, FALSE, TRUE)
ON CONFLICT (from_state, to_state) DO NOTHING;

COMMIT;