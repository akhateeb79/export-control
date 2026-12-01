-- BAFA ICP Parts 3–5: ITT policy, self-disclosures, export licences, utilisations
-- ADDITIVE ONLY

-- ITT Policy (one record per tenant)
CREATE TABLE IF NOT EXISTS icp_itt_policy (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id),
  policy_documented   BOOLEAN DEFAULT FALSE,
  document_id         UUID,
  last_reviewed       DATE,
  covered_methods     JSONB DEFAULT '[]',
  approval_role       TEXT DEFAULT 'CECO',
  restricted_countries JSONB DEFAULT '[]',
  notes               TEXT,
  updated_by          UUID REFERENCES users(id),
  updated_at          TIMESTAMPTZ DEFAULT now(),
  created_at          TIMESTAMPTZ DEFAULT now(),
  UNIQUE (tenant_id)
);

ALTER TABLE icp_itt_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_itt_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON icp_itt_policy
  USING (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid);

-- Self-Disclosure Records
CREATE TABLE IF NOT EXISTS icp_self_disclosures (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES tenants(id),
  related_case_id       UUID REFERENCES compliance_cases(id),
  disclosure_type       TEXT NOT NULL DEFAULT 'VOLUNTARY',
  violation_description TEXT,
  violation_date        DATE,
  discovery_date        DATE,
  disclosed_to          TEXT,
  disclosed_at          TIMESTAMPTZ,
  disclosed_by          UUID REFERENCES users(id),
  reference_number      TEXT,
  outcome               TEXT,
  outcome_date          DATE,
  legal_counsel_involved BOOLEAN DEFAULT FALSE,
  status                TEXT DEFAULT 'DRAFT',
  created_at            TIMESTAMPTZ DEFAULT now(),
  updated_at            TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE icp_self_disclosures ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_self_disclosures FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON icp_self_disclosures
  USING (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid);

-- Export Licences
CREATE TABLE IF NOT EXISTS export_licences (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 UUID NOT NULL REFERENCES tenants(id),
  licence_type              TEXT NOT NULL DEFAULT 'INDIVIDUAL',
  licence_number            TEXT,
  issuing_authority         TEXT,
  issue_date                DATE,
  expiry_date               DATE,
  status                    TEXT DEFAULT 'ACTIVE',
  authorised_goods_description TEXT,
  eccn_codes                TEXT[],
  authorised_value_total    NUMERIC,
  authorised_value_currency TEXT DEFAULT 'EUR',
  residual_value            NUMERIC,
  authorised_quantity       NUMERIC,
  residual_quantity         NUMERIC,
  destination_countries     TEXT[],
  authorised_recipients     JSONB DEFAULT '[]',
  conditions_text           TEXT,
  created_by                UUID REFERENCES users(id),
  created_at                TIMESTAMPTZ DEFAULT now(),
  updated_at                TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE export_licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE export_licences FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON export_licences
  USING (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid);

-- Licence Utilisations
CREATE TABLE IF NOT EXISTS licence_utilisations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id),
  licence_id          UUID NOT NULL REFERENCES export_licences(id) ON DELETE CASCADE,
  case_id             UUID REFERENCES compliance_cases(id),
  utilisation_date    DATE DEFAULT CURRENT_DATE,
  value_used          NUMERIC DEFAULT 0,
  quantity_used       NUMERIC DEFAULT 0,
  recipient_name      TEXT,
  destination_country TEXT,
  shipment_reference  TEXT,
  recorded_by         UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE licence_utilisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE licence_utilisations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON licence_utilisations
  USING (tenant_id = (current_setting('app.tenant_id', TRUE))::uuid);
