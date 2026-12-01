INSERT INTO workflow_states (code, label_key, is_terminal, is_editable) VALUES
  ('PENDING_DECISION', 'workflow.state.pending_decision', FALSE, FALSE),
  ('AWAITING_CECO_REVIEW', 'workflow.state.awaiting_ceco_review', FALSE, FALSE),
  ('FAILED', 'workflow.state.failed', TRUE, FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO lookup_values (type_code, value_code, label_key, sort_order, metadata) VALUES
  ('CASE_STATE', 'PENDING_DECISION', 'workflow.state.pending_decision', 45, NULL),
  ('CASE_STATE', 'AWAITING_CECO_REVIEW', 'workflow.state.awaiting_ceco_review', 46, NULL),
  ('CASE_STATE', 'FAILED', 'workflow.state.failed', 95, NULL)
ON CONFLICT (type_code, value_code) DO NOTHING;

INSERT INTO threshold_definitions (
  code, label_key, data_type, platform_floor, platform_default, stricter_is
) VALUES (
  'CECO_REVIEW_THRESHOLD',
  'threshold.ceco_review',
  'INTEGER',
  50,
  70,
  'HIGHER'
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO workflow_transitions (
  from_state, to_state, required_role, guard_expression,
  requires_rationale, is_system_locked
) VALUES
  ('SCREENING', 'FAILED', NULL, NULL, FALSE, TRUE),
  ('SCREENING', 'PENDING_DECISION', NULL, 'screening_complete AND classification_complete', FALSE, TRUE),
  ('PENDING_DECISION', 'AWAITING_CECO_REVIEW', NULL, NULL, FALSE, TRUE),
  ('PENDING_DECISION', 'FAILED', NULL, NULL, FALSE, TRUE),
  ('PENDING_DECISION', 'APPROVED', 'COMPLIANCE_OFFICER', 'screening_complete AND classification_complete', TRUE, TRUE),
  ('PENDING_DECISION', 'BLOCKED', 'COMPLIANCE_OFFICER', 'human_block_decision', TRUE, TRUE),
  ('AWAITING_CECO_REVIEW', 'PENDING_DECISION', 'COMPLIANCE_ADMIN', NULL, FALSE, TRUE),
  ('AWAITING_CECO_REVIEW', 'FAILED', NULL, NULL, FALSE, TRUE),
  ('AWAITING_CECO_REVIEW', 'BLOCKED', 'COMPLIANCE_OFFICER', 'human_block_decision', TRUE, TRUE)
ON CONFLICT (from_state, to_state) DO NOTHING;

INSERT INTO notification_rules (
  event_code, recipient_rule, channels, template_key, is_urgent
)
SELECT
  'CASE_STATE_AWAITING_CECO_REVIEW',
  'ROLE:COMPLIANCE_ADMIN',
  ARRAY['IN_APP'],
  'case.ceco_review_required',
  TRUE
WHERE NOT EXISTS (
  SELECT 1
    FROM notification_rules
   WHERE event_code = 'CASE_STATE_AWAITING_CECO_REVIEW'
     AND recipient_rule = 'ROLE:COMPLIANCE_ADMIN'
);