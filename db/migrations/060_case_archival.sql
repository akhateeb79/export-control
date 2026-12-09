-- Soft-archival for compliance cases. ADDITIVE ONLY.
--
-- Archiving hides a case from the registry/listing views without deleting it,
-- preserving the full audit trail and satisfying retention requirements. Used
-- to clear out abandoned/test cases (e.g. FAILED backlog) from operator views.

BEGIN;

ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_reason TEXT;

-- Partial index: the registry's hot path filters WHERE archived_at IS NULL.
CREATE INDEX IF NOT EXISTS idx_compliance_cases_active
  ON compliance_cases (tenant_id, created_at DESC)
  WHERE archived_at IS NULL;

COMMIT;
