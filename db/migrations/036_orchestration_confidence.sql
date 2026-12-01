ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS weighted_confidence NUMERIC(5,4);

CREATE INDEX IF NOT EXISTS idx_cases_weighted_confidence
  ON compliance_cases (tenant_id, weighted_confidence);

ALTER TABLE licence_exceptions
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS eligible_eccn_prefixes TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS max_uses_per_month INTEGER,
  ADD COLUMN IF NOT EXISTS requires_document BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE licence_exceptions
   SET description = COALESCE(description, name)
 WHERE description IS NULL;

INSERT INTO threshold_definitions (
  code, label_key, data_type, platform_floor, platform_default, stricter_is
) VALUES
  ('CASE_STUCK_HOURS', 'threshold.case_stuck_hours', 'INTEGER', 1, 72, 'LOWER'),
  ('SCREENING_CONFIDENCE_MIN', 'threshold.screening_confidence_min', 'INTEGER', 0, 70, 'HIGHER'),
  ('CLASSIFICATION_CONFIDENCE_MIN', 'threshold.classification_confidence_min', 'INTEGER', 0, 70, 'HIGHER')
ON CONFLICT (code) DO NOTHING;