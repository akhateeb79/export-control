-- Phase 6: Bilingual ICP criteria metadata + tenant region/version columns
-- ADDITIVE ONLY — no existing rows touched

BEGIN;

-- 1. Tenant region and platform version
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS region           TEXT NOT NULL DEFAULT 'GULF',
  ADD COLUMN IF NOT EXISTS platform_version TEXT NOT NULL DEFAULT '1.0.0';

COMMENT ON COLUMN tenants.region           IS 'Regulatory jurisdiction region (e.g. GULF, EU, US)';
COMMENT ON COLUMN tenants.platform_version IS 'Platform schema/configuration version for this tenant';

-- 2. Bilingual criterion metadata (BAFA 9-criteria programme)
CREATE TABLE IF NOT EXISTS icp_criteria_metadata (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id),
  criterion_number    SMALLINT NOT NULL CHECK (criterion_number BETWEEN 1 AND 9),
  title_en            TEXT,
  title_ar            TEXT,
  gap_en              TEXT,
  gap_ar              TEXT,
  remedy_action_en    TEXT,
  remedy_action_ar    TEXT,
  ceco_exposure_en    TEXT,
  ceco_exposure_ar    TEXT,
  updated_by          UUID REFERENCES users(id),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, criterion_number)
);

ALTER TABLE icp_criteria_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_criteria_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON icp_criteria_metadata
  USING (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid)
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid);

CREATE INDEX IF NOT EXISTS idx_icp_criteria_metadata_tenant
  ON icp_criteria_metadata (tenant_id, criterion_number);

-- 3. Case stats materialised view helper
-- Lightweight aggregate over the last 30 days used by GET /api/v1/cases/stats
CREATE OR REPLACE VIEW v_case_stats AS
SELECT
  c.tenant_id,
  count(*)                                                         AS total_cases,
  count(*) FILTER (WHERE c.created_at >= now() - interval '30 days') AS cases_last_30d,
  count(*) FILTER (WHERE c.state = 'APPROVED')                    AS approved_count,
  count(*) FILTER (WHERE c.state = 'BLOCKED')                     AS blocked_count,
  count(*) FILTER (WHERE c.state IN ('PENDING_DECISION','NEW','AWAITING_CECO_REVIEW')) AS pending_count,
  round(
    100.0 * count(*) FILTER (WHERE cl.id IS NOT NULL)
    / NULLIF(count(*), 0),
    1
  )                                                                AS classification_rate,
  round(
    count(*) FILTER (WHERE c.created_at >= now() - interval '30 days')::numeric
    / 30,
    2
  )                                                                AS cases_per_day
FROM compliance_cases c
LEFT JOIN LATERAL (
  SELECT id FROM classification_results cr
  WHERE cr.case_id = c.id AND cr.tenant_id = c.tenant_id
  LIMIT 1
) cl ON true
GROUP BY c.tenant_id;

COMMIT;
