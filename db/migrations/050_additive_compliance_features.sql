-- Additive product features for search, amendments, onboarding, calendar,
-- notifications, central documents, and party due diligence.
-- Existing migrations remain immutable.

BEGIN;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS onboarding_status VARCHAR(24) NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN IF NOT EXISTS onboarding_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

ALTER TABLE compliance_cases
  ADD COLUMN IF NOT EXISTS case_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS amended_from_case_id UUID REFERENCES compliance_cases(id),
  ADD COLUMN IF NOT EXISTS cloned_from_case_id UUID REFERENCES compliance_cases(id);

CREATE TABLE IF NOT EXISTS case_amendments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  case_id UUID NOT NULL REFERENCES compliance_cases(id) ON DELETE CASCADE,
  previous_version INTEGER NOT NULL,
  next_version INTEGER NOT NULL,
  reason TEXT NOT NULL,
  changed_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_case_amendments_case
  ON case_amendments (tenant_id, case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS compliance_calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  event_type VARCHAR(32) NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  due_date DATE NOT NULL,
  completed_at TIMESTAMPTZ,
  case_id UUID REFERENCES compliance_cases(id) ON DELETE SET NULL,
  owner_user_id UUID REFERENCES users(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_compliance_calendar_tenant_date
  ON compliance_calendar_events (tenant_id, due_date);

CREATE TABLE IF NOT EXISTS notification_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  case_id UUID REFERENCES compliance_cases(id) ON DELETE CASCADE,
  event_code VARCHAR(48) NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity VARCHAR(8) NOT NULL DEFAULT 'MEDIUM',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notification_events_user
  ON notification_events (tenant_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS document_library_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  case_id UUID REFERENCES compliance_cases(id) ON DELETE SET NULL,
  party_id UUID REFERENCES parties(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  document_type VARCHAR(32) NOT NULL DEFAULT 'OTHER',
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content BYTEA NOT NULL,
  file_hash CHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'CURRENT',
  effective_date DATE,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_document_library_tenant
  ON document_library_items (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS party_risk_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  risk_level VARCHAR(12) NOT NULL DEFAULT 'MEDIUM',
  score INTEGER CHECK (score BETWEEN 0 AND 100),
  rationale TEXT,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  next_review_due DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, party_id)
);

CREATE TABLE IF NOT EXISTS party_watchlist_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  list_name TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  reference TEXT,
  notes TEXT,
  added_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS party_due_diligence_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS party_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  document_type VARCHAR(32) NOT NULL DEFAULT 'OTHER',
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content BYTEA NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'case_amendments',
    'compliance_calendar_events',
    'notification_events',
    'document_library_items',
    'party_risk_profiles',
    'party_watchlist_entries',
    'party_due_diligence_notes',
    'party_documents'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)::uuid) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true)::uuid)',
      table_name || '_tenant_isolation', table_name
    );
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON
  case_amendments,
  compliance_calendar_events,
  notification_events,
  document_library_items,
  party_risk_profiles,
  party_watchlist_entries,
  party_due_diligence_notes,
  party_documents
TO platform_admin;

COMMIT;