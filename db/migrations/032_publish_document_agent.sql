-- Publish the document extraction prompt as a successor to the imported draft.
-- Existing migrations remain immutable.

BEGIN;

INSERT INTO agent_versions (
  id, agent_code, version_label, model_id, system_prompt, max_tokens,
  temperature, timeout_seconds, max_retries, status, published_at
)
SELECT
  '00000000-0000-0000-0000-000000000604'::uuid,
  'DOCUMENT',
  'v2',
  'claude-haiku-4-5-20251001',
  system_prompt,
  max_tokens,
  temperature,
  timeout_seconds,
  max_retries,
  'PUBLISHED',
  now()
FROM agent_versions
WHERE agent_code = 'DOCUMENT'
  AND version_label = 'v1'
ON CONFLICT (agent_code, version_label) DO NOTHING;

COMMIT;