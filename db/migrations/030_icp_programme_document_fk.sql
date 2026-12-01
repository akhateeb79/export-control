-- Complete deferred ICP references after their target tables exist.
-- The existing transaction-engine migration 024 already adds these CECO columns;
-- IF NOT EXISTS keeps this additive migration safe for a database at either
-- pre- or post-024 schema state without modifying the immutable migration.

BEGIN;

ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS ceco_review_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ceco_reviewed_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS ceco_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ceco_review_notes TEXT;

ALTER TABLE icp_programme
  ADD CONSTRAINT icp_programme_commitment_doc_fk
  FOREIGN KEY (management_commitment_doc_id) REFERENCES icp_documents(id);

COMMIT;