-- ICP Programme layer. Existing migrations 022-025 are immutable transaction-engine changes.
-- This migration introduces the first three ICP tables.

BEGIN;

CREATE TABLE icp_programme (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id),
  ceco_user_id UUID REFERENCES users(id),
  ceco_name TEXT,
  ceco_title TEXT,
  ceco_email TEXT,
  appointment_date DATE,
  bafa_form_reference TEXT,
  management_commitment_date DATE,
  management_commitment_doc_id UUID,
  notes TEXT,
  programme_status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (programme_status IN ('DRAFT', 'ACTIVE', 'UNDER_REVIEW', 'SUSPENDED')),
  last_reviewed_at TIMESTAMPTZ,
  next_review_due DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE icp_risk_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  profile_version INTEGER NOT NULL DEFAULT 1,
  business_activity_type TEXT,
  product_range_risk TEXT CHECK (product_range_risk IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  customer_geography_risk TEXT CHECK (customer_geography_risk IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  regulatory_exposure_score INTEGER CHECK (regulatory_exposure_score BETWEEN 0 AND 100),
  risk_methodology_doc_id UUID,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  next_review_due DATE,
  approved_by_ceco BOOLEAN NOT NULL DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE icp_staff_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  user_id UUID REFERENCES users(id),
  full_name TEXT NOT NULL,
  title TEXT,
  email TEXT,
  role_in_icp TEXT NOT NULL
    CHECK (role_in_icp IN ('CECO', 'DEPUTY_CECO', 'EXPORT_CONTROL_OFFICER',
                           'SALES_NOTIFIED', 'SHIPPING_NOTIFIED', 'PROJECT_MANAGER')),
  qualification_verified BOOLEAN NOT NULL DEFAULT FALSE,
  reliability_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  reliability_confirmed_by UUID REFERENCES users(id),
  reliability_confirmed_at TIMESTAMPTZ,
  appointed_date DATE,
  deputises_for UUID REFERENCES icp_staff_records(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE icp_programme ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_programme FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_programme_tenant_isolation ON icp_programme
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

ALTER TABLE icp_risk_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_risk_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_risk_profiles_tenant_isolation ON icp_risk_profiles
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

ALTER TABLE icp_staff_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_staff_records FORCE ROW LEVEL SECURITY;
CREATE POLICY icp_staff_records_tenant_isolation ON icp_staff_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMIT;