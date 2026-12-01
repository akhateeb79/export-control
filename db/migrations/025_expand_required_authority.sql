-- Licence authority names may contain multiple authorities or explanatory labels.
-- Existing migrations remain immutable; this migration extends their contract.

BEGIN;

ALTER TABLE licence_determinations
  ALTER COLUMN required_authority TYPE VARCHAR(64);

COMMIT;