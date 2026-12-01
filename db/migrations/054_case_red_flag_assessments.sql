-- BAFA ICP Part 1B: case red flag assessments per case
-- ADDITIVE ONLY

CREATE TABLE IF NOT EXISTS case_red_flag_assessments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id         UUID NOT NULL REFERENCES compliance_cases(id) ON DELETE CASCADE,
  tenant_id       UUID NOT NULL REFERENCES tenants(id),
  assessed_by     UUID REFERENCES users(id),
  assessed_at     TIMESTAMPTZ DEFAULT now(),
  flags_identified JSONB DEFAULT '[]',
  flag_count       INTEGER DEFAULT 0,
  investigation_notes TEXT,
  investigation_completed BOOLEAN DEFAULT FALSE,
  bafa_notification_required BOOLEAN DEFAULT FALSE,
  bafa_notification_notes TEXT,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE case_red_flag_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_red_flag_assessments FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON case_red_flag_assessments
  USING (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid);
