-- Slice 16B: case dossier storage reference and tenant retention acknowledgement.

BEGIN;

ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS dossier_pdf_path TEXT;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS retention_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS retention_acknowledged_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS retention_acknowledged_at TIMESTAMPTZ;

COMMIT;