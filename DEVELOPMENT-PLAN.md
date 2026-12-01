---

# Export Control & Trade Compliance Platform — Development Plan

## Project Overview
Multi-tenant SaaS export control and trade compliance platform.
Target market: Gulf re-export companies (UAE first, then KSA and Oman).
Frameworks: US EAR, OFAC, EU dual-use controls.

## Tech Stack
- Backend: Node.js + Express (REST API)
- Frontend: React + Vite + Tailwind CSS
- Name matching: Python + rapidfuzz microservice
- Database: PostgreSQL + pg_trgm
- AI: Anthropic API (primary), Groq sandbox fallback (openai/gpt-oss-20b)
- Repo: github.com/akhateeb79/export-control (private)

## Ten Non-Negotiable Compliance Rules
1. Confirmed sanctions match = permanent block, no override for any role
2. Audit rows are append-only forever, no delete or update
3. End user and end use assessments are structurally separated, never combined
4. No case reaches APPROVED without both screening_record and classification_record
5. UNVERIFIABLE never equals MET on licence condition evaluations
6. Condition MET requires reference to confirmed case-document evidence
7. Catch-all trigger from END_USE forces LICENCE_REQUIRED regardless of classification
8. Prohibited output phrases never appear in any reasoning or result field:
   - "no licence is required"
   - "is compliant"
   - "you may proceed"
   - "the party is clean"
9. Incomplete classifications cannot be cleared
10. Reruns retain exact assessment snapshots in immutable determination audit

## Phase 1 — Completed ✅

### Slice 1 — Schema & Migrations ✅
- 20 migrations applied (001–020)
- 47 database tables
- Monthly partitioned audit tables
- pg_trgm enabled

### Slice 2 — List Ingestion Pipeline ✅
- OFAC, UN, EU, BIS-denied, BIS-unverified sources
- Python/JS normalisation modules in lockstep
- CLI execution + database-driven scheduler (5 sources loaded)
- Ingestion audit logged to audit_events

### Slice 3 — Name Matching Service ✅
- Python + rapidfuzz microservice
- POST /screen endpoint
- Identical normalisation rules to JS shared module
- Threshold-based match scoring per tenant

### Slice 4 — Sanctions Agent & API Foundation ✅
- Nine-agent pipeline architecture
- agent_versions table — all prompts database-backed
- Permanent block on confirmed match, no override path
- MODEL_PROVIDER_FAILED safe diagnostic persisted

### Slice 5 — Knowledge Base & Classification Agent ✅
- Three-stage classification: extraction → SQL candidate filtering → reasoning
- ECCN entries seeded with parameters
- INSUFFICIENT_INFORMATION returned with named missing parameter
- Groq sandbox fallback active (openai/gpt-oss-20b)
- Smoke test fixtures: CONTROLLED_ITEM, UNCONTROLLED_ITEM, MISSING_DETAIL_ITEM

### Slice 6 — Licence Determination Agent ✅
- Three model calls: END_USER, END_USE, LICENCE
- RISK module: deterministic only, no model call
- Three separate assessment_results rows
- licence_condition_evaluations: MET/UNMET/UNVERIFIABLE per condition
- Catch-all from END_USE → LICENCE_REQUIRED including EAR99
- Prohibited phrase grep: 0 matches in executable code
- Incomplete classifications blocked from clearance

### Slice 7 — Workflow & Admin Modules ✅
- Case lifecycle: DRAFT→SCREENING→CLASSIFICATION→ASSESSMENT→
  DETERMINATION→PENDING_REVIEW→APPROVED/REJECTED/REFERRED
- Audit write before state transition completes
- Transition fails if audit write fails
- Append-only audit enforced
- User invitation + one-time password setup
- API client credentials with hashed-at-rest API keys
- SMTP notification delivery with console fallback
- Sanctions scheduler: 5 sources, overlap protection, audited runs

### Slice 8 — React Frontend ✅
- Vite + React + Tailwind CSS in /client
- Pages: Login, Setup, Dashboard, CaseDetail, NewCase, Parties, Admin, AdminDashboard
- Components: ScreeningResult, ClassificationResult, AssessmentResult,
  DeterminationResult, StatusBadge, PartySearch, DocumentUpload
- All workflow action buttons wired: Submit, Screen, Classify,
  Licence Determination, Decision
- MFA login flow wired
- Token refresh on 401 wired
- Role-gated pages: Admin and AdminDashboard for SUPER_ADMIN only
- Document upload attached to cases

### Admin Dashboard — SUPER_ADMIN ✅
11 sections fully wired:
1. Platform Overview — live metrics, system health
2. Tenants — create, update, usage
3. Users & Access — full lifecycle, force logout, session management
4. Case Oversight — all/stuck/overrides/sanctions-blocks
5. Sanctions & Lists — sync, diff, embargo management
6. Agents & Classification — versions, prompts, activation, stats
7. Licence Configuration — exceptions, conditions, rates
8. Compliance Rules — thresholds, red flag rules
9. Audit & Reports — log, CSV export, outcomes, sanctions hits,
   workflow time, tenant summary
10. System Operations — health, scheduler, errors, SMTP test
11. Notifications — rules, delivery log

## Phase 1 — Production Checklist
- [ ] Fix document upload reset error
- [ ] Create SUPER_ADMIN account via /setup
- [ ] Add Anthropic API credit for live classifications
- [ ] Publish to Replit production URL
- [ ] Load demo seed data
- [ ] End-to-end test with one real case
- [ ] Configure SMTP credentials in environment
- [ ] Set GROQ_API_KEY in production secrets

## Phase 2 — Planned

### Slice 9 — Document Intelligence Agent
- PDF/image ingestion
- Field extraction via AI (party, product, end use, HS code)
- Case auto-population from extracted data
- Confidence scoring per extracted field
- Inconsistency flagging

### Slice 10 — KSA Expansion
- KSA-specific regulatory rules
- Arabic language support in matching
- KSA tenant onboarding

### Slice 11 — Oman Expansion
- Oman-specific regulatory rules
- Oman tenant onboarding

### Slice 12 — Reporting & Analytics
- Regulatory submission reports
- Executive compliance dashboards
- Trend analysis

## Key Architectural Decisions (Locked)
- Composite PKs (id, occurred_at) and (id, accessed_at) on audit tables
- Monthly range partitioning on audit tables
- Existing migrations never modified — fixes go in new numbered migrations
- Python and JS normalisation modules must stay identical
- All prompts database-backed via agent_versions — never inlined
- Groq fallback fires only on MODEL_PROVIDER_FAILED, never proactively
- SUPER_ADMIN setup endpoint disabled after first use

## API Endpoints — Full List

### Setup
- GET /api/setup
- POST /api/setup

### Auth
- POST /api/v1/auth/login
- POST /api/v1/auth/mfa/verify
- POST /api/v1/auth/refresh

### Cases
- GET /api/v1/cases
- POST /api/v1/cases
- GET /api/v1/cases/:id
- POST /api/v1/cases/:id/submit
- POST /api/v1/cases/:id/classify
- GET /api/v1/cases/:id/classification
- POST /api/v1/cases/:id/licence-determination
- GET /api/v1/cases/:id/licence-determination
- POST /api/v1/cases/:id/decision
- POST /api/v1/cases/:id/documents
- GET /api/v1/cases/:id/documents

### Parties
- GET /api/v1/parties
- POST /api/v1/parties
- GET /api/v1/parties/:id

### Admin — Users
- GET /api/v1/admin/users
- POST /api/v1/admin/users
- PATCH /api/v1/admin/users/:id
- POST /api/v1/admin/users/:id/deactivate
- POST /api/v1/admin/users/:id/invite
- POST /api/v1/admin/users/:id/force-logout
- GET /api/v1/admin/sessions
- POST /api/v1/admin/api-clients
- POST /api/v1/admin/api-clients/:id/rotate

### Admin — Cases
- GET /api/v1/admin/cases
- GET /api/v1/admin/cases/stuck
- GET /api/v1/admin/cases/overrides
- GET /api/v1/admin/cases/sanctions-blocks

### Admin — Tenants
- GET /api/v1/admin/tenants
- POST /api/v1/admin/tenants
- PATCH /api/v1/admin/tenants/:id
- GET /api/v1/admin/tenants/:id/usage

### Admin — Lists
- GET /api/v1/admin/lists
- POST /api/v1/admin/lists/:id/sync
- GET /api/v1/admin/lists/:id/diff
- GET /api/v1/admin/embargoes
- PATCH /api/v1/admin/embargoes/:id

### Admin — Agents
- GET /api/v1/admin/agents
- GET /api/v1/admin/agents/:id/versions
- POST /api/v1/admin/agents/:id/versions
- PATCH /api/v1/admin/agents/:id/versions/:vid/activate
- PATCH /api/v1/admin/agents/:id/versions/:vid/retire
- GET /api/v1/admin/agents/stats

### Admin — Licence
- GET /api/v1/admin/licence-exceptions
- POST /api/v1/admin/licence-exceptions
- PATCH /api/v1/admin/licence-exceptions/:id
- GET /api/v1/admin/licence-exceptions/stats

### Admin — Rules
- GET /api/v1/admin/thresholds
- PATCH /api/v1/admin/thresholds/:id
- GET /api/v1/admin/red-flag-rules
- POST /api/v1/admin/red-flag-rules
- PATCH /api/v1/admin/red-flag-rules/:id

### Admin — Audit & Reports
- GET /api/v1/admin/audit
- GET /api/v1/admin/audit/export
- GET /api/v1/admin/reports/outcomes
- GET /api/v1/admin/reports/sanctions-hits
- GET /api/v1/admin/reports/workflow-time
- GET /api/v1/admin/reports/tenant-summary

### Admin — System
- GET /api/v1/admin/system/health
- GET /api/v1/admin/system/scheduler
- POST /api/v1/admin/system/scheduler/:id/run
- GET /api/v1/admin/system/errors
- POST /api/v1/admin/system/smtp/test

### Admin — Notifications
- GET /api/v1/admin/notification-rules
- POST /api/v1/admin/notification-rules
- PATCH /api/v1/admin/notification-rules/:id
- GET /api/v1/admin/notification-rules/delivery-log

### Internal
- POST /screen (matching microservice)

## Demo Credentials (Development Only)
- SUPER_ADMIN: admin@gulftrade.ae / Demo@12345
- COMPLIANCE_OFFICER: officer1@gulftrade.ae / Demo@12345
- ANALYST: analyst@gulftrade.ae / Demo@12345

## Environment Variables Required
- DATABASE_URL
- ANTHROPIC_API_KEY
- GROQ_API_KEY
- JWT_SECRET
- SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
- PORT (default 3000)

---

Report: file updated only.