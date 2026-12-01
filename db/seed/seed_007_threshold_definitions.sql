INSERT INTO threshold_definitions (
  code,
  label_key,
  data_type,
  platform_floor,
  platform_default,
  stricter_is
) VALUES
  ('SANCTIONS_POSSIBLE_HIT', 'threshold.sanctions_possible_hit', 'NUMERIC', 85, 85, 'HIGHER'),
  ('SANCTIONS_CONFIRMED', 'threshold.sanctions_confirmed', 'NUMERIC', 90, 95, 'HIGHER'),
  ('SCREENING_CONFIRMED_HIT_THRESHOLD', 'threshold.screening_confirmed_hit', 'NUMERIC', 95, 95, 'HIGHER'),
  ('SCREENING_POTENTIAL_HIT_THRESHOLD', 'threshold.screening_potential_hit', 'NUMERIC', 85, 85, 'HIGHER'),
  ('SCREENING_REQUIRE_CORROBORATION', 'threshold.screening_require_corroboration', 'BOOLEAN', 1, 1, 'HIGHER'),
  ('CLASSIFY_MIN_CONF', 'threshold.classify_min_conf', 'NUMERIC', 70, 80, 'HIGHER'),
  ('DOCUMENT_CONFIRM_CONF', 'threshold.document_confirm_conf', 'NUMERIC', 80, 85, 'HIGHER')
ON CONFLICT (code) DO NOTHING;