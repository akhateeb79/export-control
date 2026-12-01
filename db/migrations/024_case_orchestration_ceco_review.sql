-- Case orchestration and CECO review gate. Existing migrations remain immutable.

BEGIN;

ALTER TABLE compliance_cases
  ADD COLUMN ceco_review_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN ceco_reviewed_by UUID REFERENCES users(id),
  ADD COLUMN ceco_reviewed_at TIMESTAMPTZ,
  ADD COLUMN ceco_review_notes TEXT,
  ADD COLUMN unified_recommendation JSONB;

ALTER TABLE users
  ADD COLUMN display_name TEXT;

UPDATE users
   SET display_name = email
 WHERE display_name IS NULL;

COMMIT;