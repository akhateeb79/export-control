-- Require corroboration for high-scoring sanctions matches and route
-- uncorroborated matches through an auditable officer review.

CREATE TABLE IF NOT EXISTS screening_review_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  case_id UUID NOT NULL REFERENCES compliance_cases(id),
  party_id UUID NOT NULL REFERENCES parties(id),
  screening_result_id UUID NOT NULL REFERENCES screening_results(id),
  matched_entry_id UUID REFERENCES sanctions_entries(id),
  source_code VARCHAR(48) NOT NULL REFERENCES list_sources(code),
  decision VARCHAR(32) NOT NULL CHECK (decision IN ('FALSE_POSITIVE_CONFIRMED', 'SANCTIONS_HIT_CONFIRMED')),
  rationale TEXT NOT NULL,
  decided_by UUID NOT NULL REFERENCES users(id),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, party_id, matched_entry_id, source_code)
);

CREATE INDEX IF NOT EXISTS idx_screening_review_decisions_case
  ON screening_review_decisions (tenant_id, case_id, decided_at DESC);

ALTER TABLE screening_review_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE screening_review_decisions FORCE ROW LEVEL SECURITY;

CREATE POLICY screening_review_decisions_tenant_isolation
  ON screening_review_decisions
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

INSERT INTO workflow_states (code, label_key, is_terminal, is_editable)
VALUES ('SCREENING_REVIEW', 'workflow.state.screening_review', FALSE, TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO workflow_transitions (
  from_state, to_state, required_role, guard_expression,
  requires_rationale, is_system_locked
) VALUES
  ('SCREENING', 'SCREENING_REVIEW', NULL, 'potential_sanctions_match', FALSE, TRUE),
  ('SCREENING_REVIEW', 'SCREENING', 'COMPLIANCE_OFFICER', 'false_positive_confirmed', TRUE, TRUE),
  ('SCREENING_REVIEW', 'BLOCKED', 'COMPLIANCE_OFFICER', 'human_block_decision', TRUE, TRUE)
ON CONFLICT (from_state, to_state) DO NOTHING;

INSERT INTO threshold_definitions (
  code, label_key, data_type, platform_floor, platform_default, stricter_is
) VALUES
  ('SCREENING_CONFIRMED_HIT_THRESHOLD', 'threshold.screening_confirmed_hit', 'NUMERIC', 95, 95, 'HIGHER'),
  ('SCREENING_POTENTIAL_HIT_THRESHOLD', 'threshold.screening_potential_hit', 'NUMERIC', 85, 85, 'HIGHER'),
  ('SCREENING_REQUIRE_CORROBORATION', 'threshold.screening_require_corroboration', 'BOOLEAN', 1, 1, 'HIGHER')
ON CONFLICT (code) DO UPDATE SET
  platform_floor = EXCLUDED.platform_floor,
  platform_default = EXCLUDED.platform_default,
  stricter_is = EXCLUDED.stricter_is;

GRANT SELECT, INSERT ON screening_review_decisions TO platform_admin;