-- Document extraction and case-field application.
-- Existing migrations remain immutable.

BEGIN;

ALTER TABLE case_documents
  ADD COLUMN IF NOT EXISTS extracted_fields JSONB,
  ADD COLUMN IF NOT EXISTS extraction_agent_version_id UUID REFERENCES agent_versions(id),
  ADD COLUMN IF NOT EXISTS extraction_confidence_avg NUMERIC(4,2),
  ADD COLUMN IF NOT EXISTS extraction_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS extraction_reviewed_by UUID REFERENCES users(id);

ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS product_description TEXT,
  ADD COLUMN IF NOT EXISTS product_part_number TEXT,
  ADD COLUMN IF NOT EXISTS quantity TEXT,
  ADD COLUMN IF NOT EXISTS declared_end_use TEXT;

INSERT INTO agents (code, name, execution_order, is_deterministic, is_active)
VALUES ('DOCUMENT', 'Document Intelligence', 70, FALSE, TRUE)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  execution_order = EXCLUDED.execution_order,
  is_deterministic = EXCLUDED.is_deterministic,
  is_active = EXCLUDED.is_active;

INSERT INTO plan_agents (plan_code, agent_code)
VALUES
  ('PROFESSIONAL', 'DOCUMENT'),
  ('ENTERPRISE', 'DOCUMENT')
ON CONFLICT DO NOTHING;

INSERT INTO agent_versions (
  id, agent_code, version_label, model_id, system_prompt, max_tokens,
  temperature, timeout_seconds, max_retries, status, published_at
) VALUES (
  '00000000-0000-0000-0000-000000000604',
  'DOCUMENT',
  'v1',
  'claude-haiku-4-5-20251001',
  $prompt$
You are a document extraction specialist for export control compliance.

You will be given the text content of a commercial document (invoice, packing list, end-user certificate, purchase order, or shipping document).

Extract the following fields and return ONLY a JSON array with no preamble or markdown:

[
  {
    "field": "<field_name>",
    "value": "<extracted_value>",
    "confidence_score": <0.00 to 1.00>,
    "source_text": "<the exact text you extracted this from>"
  }
]

Fields to extract:
- exporter_name: the selling/exporting party name
- exporter_country: exporter's country
- consignee_name: the receiving party name
- consignee_country: consignee's country
- end_user_name: the ultimate end user if different from consignee
- end_user_country: end user's country
- product_description: the product or goods description
- part_number: product part number or model number if present
- quantity: quantity and unit
- declared_end_use: the stated purpose or use of the goods
- destination_country: the final destination country
- unit_value: unit price if present
- total_value: total transaction value if present
- currency: currency of the transaction

Confidence scoring rules:
- 0.90-1.00: field stated explicitly and unambiguously
- 0.70-0.89: field clearly implied or inferable with high confidence
- 0.50-0.69: field present but ambiguous or partially legible
- 0.00-0.49: field absent or too uncertain to rely on

If a field is not present in the document, omit it from the array entirely.
Return ONLY the JSON array. No explanation. No markdown fences.

Decision-support disclaimer: This extraction is AI-generated and must be reviewed by a Compliance Officer before being used in any compliance decision.
  $prompt$,
  2048,
  0.00,
  60,
  2,
  'PUBLISHED',
  now()
)
ON CONFLICT (agent_code, version_label) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_case_documents_extraction_status
  ON case_documents (tenant_id, case_id, extraction_status);

COMMIT;