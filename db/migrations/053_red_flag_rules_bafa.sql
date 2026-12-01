-- BAFA ICP Section 5 red flag rules seed
-- Stored in lookup_values with type_code = 'RED_FLAG'
-- ADDITIVE ONLY: ON CONFLICT DO NOTHING

INSERT INTO lookup_types (code, name, is_system)
VALUES ('RED_FLAG', 'Red Flag Rules', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO lookup_values (type_code, value_code, label_key, sort_order, metadata, is_active)
VALUES
  -- PROCUREMENT_ATTEMPT — BAFA Section 5.1
  ('RED_FLAG', 'RF-001', 'rf.identity_unclear',           10, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-002', 'rf.destination_evasive',        20, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-003', 'rf.end_use_inconsistent',       30, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-004', 'rf.unusual_payment',            40, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-005', 'rf.excessive_quantity',         50, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-006', 'rf.no_after_sales',             60, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-007', 'rf.overspec_for_use',           70, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-008', 'rf.unfamiliar_with_product',    80, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-009', 'rf.third_party_freight',        90, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-010', 'rf.new_customer_embargoed',    100, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-011', 'rf.inconsistent_docs',         110, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-012', 'rf.proscribed_country_transit',120, '{"category":"PROCUREMENT_ATTEMPT","severity":"HIGH","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-013', 'rf.known_entity_listed',       130, '{"category":"PROCUREMENT_ATTEMPT","severity":"CRITICAL","bafa_section":"5.1","requires_investigation":true,"requires_notification":true}', TRUE),
  ('RED_FLAG', 'RF-014', 'rf.packaging_mislabelled',     140, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-015', 'rf.price_manipulation',        150, '{"category":"PROCUREMENT_ATTEMPT","severity":"MEDIUM","bafa_section":"5.1","requires_investigation":true,"requires_notification":false}', TRUE),
  -- EXPERTISE_TRANSFER — BAFA Section 5.2
  ('RED_FLAG', 'RF-016', 'rf.itt_no_employment',         160, '{"category":"EXPERTISE_TRANSFER","severity":"HIGH","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-017', 'rf.itt_foreign_national',      170, '{"category":"EXPERTISE_TRANSFER","severity":"HIGH","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-018', 'rf.itt_classified_project',    180, '{"category":"EXPERTISE_TRANSFER","severity":"HIGH","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-019', 'rf.itt_emailed_tech_data',     190, '{"category":"EXPERTISE_TRANSFER","severity":"HIGH","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-020', 'rf.itt_online_access',         200, '{"category":"EXPERTISE_TRANSFER","severity":"MEDIUM","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-021', 'rf.itt_verbal_transfer',       210, '{"category":"EXPERTISE_TRANSFER","severity":"MEDIUM","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-022', 'rf.itt_conference_presentation',220,'{"category":"EXPERTISE_TRANSFER","severity":"MEDIUM","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  ('RED_FLAG', 'RF-023', 'rf.itt_training_embargoed_national',230,'{"category":"EXPERTISE_TRANSFER","severity":"HIGH","bafa_section":"5.2","requires_investigation":true,"requires_notification":false}', TRUE),
  -- TERRORISM_RISK — BAFA Section 5.3
  ('RED_FLAG', 'RF-024', 'rf.terrorism_end_use_stated',  240, '{"category":"TERRORISM_RISK","severity":"CRITICAL","bafa_section":"5.3","requires_investigation":true,"requires_notification":true}', TRUE),
  ('RED_FLAG', 'RF-025', 'rf.terrorism_sanctioned_link', 250, '{"category":"TERRORISM_RISK","severity":"CRITICAL","bafa_section":"5.3","requires_investigation":true,"requires_notification":true}', TRUE)
ON CONFLICT (type_code, value_code) DO NOTHING;
