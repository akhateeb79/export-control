-- Platform administration fields for lifecycle-managed ECCN knowledge.
-- Existing migrations remain immutable; this migration extends their contracts.

BEGIN;

ALTER TABLE eccn_entries
  ADD COLUMN status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN effective_date DATE,
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD CONSTRAINT eccn_entries_status_check CHECK (status IN ('ACTIVE', 'RETIRED'));

UPDATE eccn_entries entry
   SET effective_date = versions.effective_from
  FROM control_list_versions versions
 WHERE versions.id = entry.version_id
   AND entry.effective_date IS NULL;

ALTER TABLE eccn_entries
  ALTER COLUMN effective_date SET NOT NULL;

ALTER TABLE eccn_parameters
  ADD COLUMN notes TEXT,
  ADD COLUMN status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD CONSTRAINT eccn_parameters_status_check CHECK (status IN ('ACTIVE', 'RETIRED'));

ALTER TABLE eccn_parameters
  DROP CONSTRAINT eccn_parameters_versioned_entry_fkey,
  ADD CONSTRAINT eccn_parameters_versioned_entry_fkey
    FOREIGN KEY (version_id, eccn)
    REFERENCES eccn_entries(version_id, eccn)
    ON UPDATE CASCADE
    ON DELETE RESTRICT;

CREATE INDEX idx_eccn_active_management
  ON eccn_entries (version_id, status, category, product_group, eccn);

CREATE INDEX idx_eccn_parameters_active_management
  ON eccn_parameters (version_id, eccn, status, parameter_key);

GRANT INSERT, UPDATE ON eccn_entries, eccn_parameters TO platform_admin;

COMMIT;