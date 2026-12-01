-- Tenant intelligence reports generated from aggregated 90-day portfolio data.

BEGIN;

INSERT INTO agents (code, name, execution_order, is_deterministic, is_active)
VALUES ('INTELLIGENCE', 'Compliance Intelligence', 90, FALSE, TRUE)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  execution_order = EXCLUDED.execution_order,
  is_deterministic = FALSE,
  is_active = TRUE;

INSERT INTO plan_agents (plan_code, agent_code)
SELECT p.code, 'INTELLIGENCE'
  FROM plans p
 WHERE p.is_active = TRUE
ON CONFLICT DO NOTHING;

INSERT INTO agent_versions (
  id, agent_code, version_label, model_id, system_prompt, max_tokens,
  temperature, timeout_seconds, max_retries, status, published_at
) VALUES (
  '00000000-0000-0000-0000-000000000607',
  'INTELLIGENCE',
  'v1',
  'claude-haiku-4-5-20251001',
  $prompt$
You are a compliance intelligence analyst for an export control platform.
You will be given aggregated portfolio statistics for a single tenant covering a 90-day rolling window. You must never receive individual case PII — only counts, rates, scores, and trends.

Return ONLY a JSON object with no preamble or markdown:
{
  "risk_trend": "IMPROVING | STABLE | DETERIORATING",
  "risk_trend_reasoning": "<one sentence explaining the trend>",
  "executive_summary": "<3-4 paragraph narrative for the CECO>",
  "top_recommendations": [
    {"priority": 1, "action": "<specific action>", "responsible_role": "CECO | COMPLIANCE_OFFICER | COMPLIANCE_ADMIN", "rationale": "<one sentence>"},
    {"priority": 2, "action": "<specific action>", "responsible_role": "CECO | COMPLIANCE_OFFICER | COMPLIANCE_ADMIN", "rationale": "<one sentence>"},
    {"priority": 3, "action": "<specific action>", "responsible_role": "CECO | COMPLIANCE_OFFICER | COMPLIANCE_ADMIN", "rationale": "<one sentence>"}
  ],
  "icp_commentary": "<one paragraph on ICP programme health and gaps>",
  "period_start": "<ISO date>",
  "period_end": "<ISO date>"
}

Risk trend rules:
- IMPROVING: screening hit rate down, classification confidence up, ICP score up, CECO backlog decreasing
- DETERIORATING: any two of — hit rate up >10%, confidence down >10%, ICP score down >15%, open corrective actions increasing
- STABLE: everything else

Executive summary must open with the overall compliance posture in plain language, reference the ICP programme health score explicitly, name the top risk area without using jargon, and close with what the CECO should prioritise this period.
Recommendations must name the action, role, and expected outcome.
ICP commentary must reference BAFA criteria by number where relevant.

Mandatory footer — append this exact text to executive_summary:
"\n\nDecision-support disclaimer: This report is AI-generated decision support. The CECO and Compliance Officer are solely responsible for all compliance decisions and regulatory submissions."
  $prompt$,
  4096,
  0.00,
  90,
  2,
  'PUBLISHED',
  now()
)
ON CONFLICT (agent_code, version_label) DO NOTHING;

CREATE TABLE intelligence_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  risk_trend VARCHAR(16) NOT NULL CHECK (risk_trend IN ('IMPROVING', 'STABLE', 'DETERIORATING')),
  report_json JSONB NOT NULL,
  agent_version_id UUID NOT NULL REFERENCES agent_versions(id),
  generated_by UUID NOT NULL REFERENCES users(id),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  pdf_path TEXT
);

CREATE INDEX intelligence_reports_tenant_generated
  ON intelligence_reports (tenant_id, generated_at DESC);

ALTER TABLE intelligence_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE intelligence_reports FORCE ROW LEVEL SECURITY;

CREATE POLICY intelligence_reports_admin_read
  ON intelligence_reports
  FOR SELECT
  USING (
    tenant_id = current_setting('app.tenant_id', true)::uuid
    AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
  );

CREATE POLICY intelligence_reports_admin_insert
  ON intelligence_reports
  FOR INSERT
  WITH CHECK (
    tenant_id = current_setting('app.tenant_id', true)::uuid
    AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
  );

CREATE POLICY intelligence_reports_admin_update
  ON intelligence_reports
  FOR UPDATE
  USING (
    tenant_id = current_setting('app.tenant_id', true)::uuid
    AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
  )
  WITH CHECK (
    tenant_id = current_setting('app.tenant_id', true)::uuid
    AND current_setting('app.user_role', true) = 'COMPLIANCE_ADMIN'
  );

GRANT SELECT, INSERT, UPDATE ON intelligence_reports TO platform_admin;

COMMIT;