-- BAFA ICP Part 2: catch-all assessment column on compliance_cases
-- ADDITIVE ONLY

ALTER TABLE compliance_cases ADD COLUMN IF NOT EXISTS catch_all_assessment JSONB;
