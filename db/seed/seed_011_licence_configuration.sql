BEGIN;

INSERT INTO plan_agents (plan_code, agent_code) VALUES
  ('PROFESSIONAL', 'END_USER'),
  ('PROFESSIONAL', 'END_USE'),
  ('PROFESSIONAL', 'RISK'),
  ('PROFESSIONAL', 'LICENCE'),
  ('ENTERPRISE', 'END_USER'),
  ('ENTERPRISE', 'END_USE'),
  ('ENTERPRISE', 'RISK'),
  ('ENTERPRISE', 'LICENCE')
ON CONFLICT DO NOTHING;

UPDATE agent_versions
   SET status = 'PUBLISHED',
       published_at = COALESCE(published_at, now())
 WHERE agent_code IN ('END_USER', 'END_USE', 'LICENCE')
   AND version_label = 'v1'
   AND status = 'DRAFT';

INSERT INTO agent_versions (
  id, agent_code, version_label, model_id, system_prompt, max_tokens,
  temperature, timeout_seconds, max_retries, status, published_at
) VALUES (
  '00000000-0000-0000-0000-000000000106',
  'RISK',
  'v1',
  'deterministic',
  'Deterministic risk scoring configuration. No model invocation is permitted for this agent.',
  1,
  0,
  1,
  0,
  'PUBLISHED',
  now()
)
ON CONFLICT (agent_code, version_label) DO NOTHING;

INSERT INTO lookup_types (code, name, is_system) VALUES
  ('RISK_WEIGHT', 'Risk assessment scoring configuration', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO lookup_values (type_code, value_code, label_key, sort_order, metadata) VALUES
  ('RISK_WEIGHT', 'END_USER_COMPONENT', 'risk.weight.end_user', 10, '{"value":0.35}'::jsonb),
  ('RISK_WEIGHT', 'END_USE_COMPONENT', 'risk.weight.end_use', 20, '{"value":0.35}'::jsonb),
  ('RISK_WEIGHT', 'SCREENING_COMPONENT', 'risk.weight.screening', 30, '{"value":0.10}'::jsonb),
  ('RISK_WEIGHT', 'RED_FLAGS_COMPONENT', 'risk.weight.red_flags', 40, '{"value":0.10}'::jsonb),
  ('RISK_WEIGHT', 'DESTINATION_COMPONENT', 'risk.weight.destination', 50, '{"value":0.10}'::jsonb),
  ('RISK_WEIGHT', 'SCREENING_CLEAR', 'risk.score.screening_clear', 60, '{"value":0}'::jsonb),
  ('RISK_WEIGHT', 'SCREENING_POSSIBLE_HIT', 'risk.score.screening_possible', 70, '{"value":80}'::jsonb),
  ('RISK_WEIGHT', 'SCREENING_CONFIRMED_HIT', 'risk.score.screening_confirmed', 80, '{"value":100}'::jsonb),
  ('RISK_WEIGHT', 'RED_FLAG_LOW', 'risk.score.red_flag_low', 90, '{"value":25}'::jsonb),
  ('RISK_WEIGHT', 'RED_FLAG_MEDIUM', 'risk.score.red_flag_medium', 100, '{"value":60}'::jsonb),
  ('RISK_WEIGHT', 'RED_FLAG_HIGH', 'risk.score.red_flag_high', 110, '{"value":100}'::jsonb)
ON CONFLICT (type_code, value_code) DO NOTHING;

INSERT INTO licence_exceptions (code, regime, name, full_text) VALUES
  (
    'STA',
    'EAR',
    'Strategic Trade Authorization',
    'Representative STA reference text. Availability depends on destination eligibility, consignee notification, and a written prior-consignee statement.'
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO licence_exception_conditions (
  id, exception_code, sequence, condition_text, is_verifiable_automatically
) VALUES
  (1001, 'STA', 1, 'The destination is eligible for Strategic Trade Authorization for the relevant item.', TRUE),
  (1002, 'STA', 2, 'The consignee received written notification of the applicable control classification.', FALSE),
  (1003, 'STA', 3, 'A signed prior-consignee statement is retained for the transaction.', FALSE)
ON CONFLICT (id) DO NOTHING;

COMMIT;