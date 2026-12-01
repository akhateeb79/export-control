# Nine-Agent Trade Compliance Platform — Business and Technical Report

**Report date:** 29 August 2026  
**Basis:** Current repository, live development database, running Matching service/API/client workflows, automated verification, and one live test-case submission.

## 1. Executive summary

The platform has a strong, auditable core for sanctions screening, product classification, end-user/end-use assessment, deterministic risk scoring, licence determination, tenant isolation, and case workflow. It does **not**, however, currently operate as nine independently executable agents coordinated by a central orchestrator.

The implemented live pipeline is:

1. User creates a tenant-scoped case.
2. Submission synchronously invokes deterministic sanctions screening.
3. The client separately requests product classification.
4. An asynchronous worker runs classification extraction, deterministic candidate filtering, and classification reasoning.
5. The client separately requests licence determination.
6. The licence service runs END_USER, END_USE, deterministic RISK, then LICENCE.
7. A human compliance officer records the final approval or block decision.

Document Intelligence has upload/storage only, Audit & Monitoring is infrastructure rather than an executable agent, and Compliance Intelligence is dashboard/reporting infrastructure rather than an executable analytical agent.

| # | Business agent | Current status | Live execution |
|---|---|---|---|
| 1 | Product Classification | **Built** | Yes, under `CLASSIFIER_EXTRACTION` and `CLASSIFIER_REASONING` |
| 2 | Sanctions & Denied-Party Screening | **Built, operationally blocked for new live submissions** | Yes, deterministic matching service; current BIS reference data is incomplete |
| 3 | End User Assessment | **Built** | Yes, inside the licence service |
| 4 | End Use Assessment | **Built** | Yes, inside the licence service |
| 5 | Risk Assessment | **Built** | Yes, deterministic calculation inside the licence service |
| 6 | Licence Decision | **Built** | Yes, inside the licence service |
| 7 | Document Intelligence | **Partially built** | No model execution; upload/list only |
| 8 | Audit & Compliance Monitoring | **Partially built** | Audit infrastructure executes; no separate agent |
| 9 | Compliance Intelligence & Reporting | **Partially built** | Reports and dashboards execute; no separate agent |

### Current model/version configuration

The live database contains these configured versions:

| Agent code | Version | Status | Provider/model | Runtime use |
|---|---:|---|---|---|
| `CLASSIFY` | 1 | Draft | Anthropic `claude-haiku-4-5-20251001` | **Unused legacy catalogue version** |
| `CLASSIFIER_EXTRACTION` | 1 | Published | Anthropic `claude-haiku-4-5-20251001` | Used |
| `CLASSIFIER_EXTRACTION` | 2 | Published | Anthropic `claude-haiku-4-5-20251001` | Latest published version used |
| `CLASSIFIER_REASONING` | 1 | Published | Anthropic `claude-sonnet-4-6` | Used |
| `END_USER` | 1 | Published | Anthropic `claude-sonnet-4-6` | Used |
| `END_USE` | 1 | Published | Anthropic `claude-sonnet-4-6` | Used |
| `RISK` | 1 | Published | `DETERMINISTIC` | Used for attribution; calculation is source code |
| `LICENCE` | 1 | Published | Anthropic `claude-sonnet-4-6` | Used |
| `DOCUMENT` | 1 | Draft | Anthropic `claude-haiku-4-5-20251001` | Not invoked |
| `SANCTIONS` | — | — | Deterministic catalogue entry | Runtime does not load an agent version |
| `AUDIT` | — | — | Deterministic catalogue entry | No executable agent version |
| `INTELLIGENCE` | — | — | Catalogue entry | No executable agent version |

All production model prompts are loaded from `agent_versions.system_prompt`. No production runtime prompt is hardcoded in application source.

---

## 2. Cross-platform architecture and deviations

### 2.1 Orchestration

There is no separate orchestrator module. Sequencing is distributed across:

- `api/server.js` — starts the Express API, classification worker, and sanctions ingestion scheduler.
- `api/app.js` — creates services and mounts routers.
- `api/cases.js` — exposes create, submit, classify, licence, read, and decision endpoints.
- `api/sanctions.js` — runs sanctions screening synchronously during submit.
- `api/classification.js` — queues and asynchronously processes classification jobs.
- `api/licence.js` — internally sequences END_USER, END_USE, RISK, and LICENCE.
- `api/workflow.js` — enforces live workflow guards.
- `src/workflow/case-lifecycle.js` — contains an alternate lifecycle abstraction but is not wired into the live API.

**Deviation:** The design documents describe orchestration across nine agents. The current product relies on client-driven calls plus one internal licence sequence. Classification and sanctions are not automatically parallelized, licence determination is not automatically triggered when prerequisites complete, and agents 7–9 are not part of a case-level execution graph.

### 2.2 Multi-tenancy and platform administration

- Tenant tables use PostgreSQL RLS and forced RLS.
- Platform routes require `SUPER_ADMIN` with `tenant_id IS NULL`.
- Platform administrators use a platform transaction and `platform_admin` database role.
- Products are tenant-owned; platform administrators receive cross-tenant read visibility.

The live RLS check found **32 tenant-bearing tables**, all with `rowsecurity=true` and `relforcerowsecurity=true`, including cases, parties, products, screening results, classifications, assessments, determinations, audit events, and their active partitions.

**Deviation:** `platform_admin` has `UPDATE` privilege on `audit_events`, although the append-only trigger rejects updates. This is defense in depth rather than least privilege. `platform_readonly` correctly has SELECT-only access in the sampled check.

### 2.3 Audit integrity

- `audit_events` has BEFORE UPDATE and BEFORE DELETE append-only triggers.
- `workflow_transitions` has BEFORE UPDATE and BEFORE DELETE system-lock triggers.
- API tests verify that audit rows reject updates and deletes and that state updates fail if their audit write fails.

### 2.4 Browser security

**Deviation:** Access and refresh tokens are stored in browser `localStorage` in `client/src/lib/auth.js`. This conflicts with the documented continuous verification expectation that browser storage contain no credentials. The dashboard theme preference is also stored in `localStorage`, but that value is non-sensitive.

### 2.5 Operational sanctions data

The live reference-data check found:

- `OFAC_SDN`: active, approximately 34 hours old.
- `OFAC_CONSOLIDATED`: active, approximately 27 hours old.
- `BIS_DPL`: no active version.
- `BIS_ENTITY`: no active version.
- `BIS_UVL`: no active version.

Because runtime configuration checks every active source, new case submission currently fails closed with `STALE_REFERENCE_DATA` before matching begins.

---

## 3. Agent 1 — Product Classification

### Status

**Built.** The business capability is implemented as two published runtime stages, not as the seeded `CLASSIFY` agent.

### Business purpose

Convert a tenant’s product description and technical specifications into an evidence-backed US EAR classification result. The service extracts relevant attributes, narrows the ECCN candidate set deterministically, uses a reasoning model only after narrowing, records provenance, and flags incomplete or low-confidence results for human review.

### Role/prompt configuration

- `CLASSIFIER_EXTRACTION`: extract only explicit technical attributes from supplied product data; do not infer unstated facts.
- `CLASSIFIER_REASONING`: reason only over the supplied deterministic candidate set; cite the selected entry and explain the result.
- Runtime prompts come from published `agent_versions.system_prompt`.
- Model configuration:
  - Extraction: Anthropic `claude-haiku-4-5-20251001`.
  - Reasoning: Anthropic `claude-sonnet-4-6`.
- Both stages use temperature `0`.

### Inputs

- Tenant ID, case ID, requesting user.
- Product name.
- Technical description.
- Structured specifications.
- Country of origin.
- Active EAR control-list version.
- Published extraction/reasoning agent versions.
- Minimum confidence configuration.

### Model calls

1. Extraction model receives product name, technical description, specifications, and origin.
2. Source code filters the active ECCN/parameter knowledge base using extracted attributes.
3. Reasoning model receives product data, extracted attributes, and the narrowed candidate set.

### Outputs

- Job status: `QUEUED`, `RUNNING`, `COMPLETED`, or `FAILED`.
- Result status: `CLASSIFIED`, `EAR99`, `INSUFFICIENT_INFORMATION`, `CANDIDATE_SET_INADEQUATE`, or `FAILED`.
- ECCN or EAR99.
- Confidence.
- Cited entry and reasoning.
- Candidates considered and rejection reasons.
- Human-review and revalidation flags.
- Agent/model/control-list provenance.
- Immutable audit events.

### Files belonging to this capability

- `api/classification.js` — complete classification runtime, candidate filtering, caching, persistence, and worker.
- `api/cases.js` — classify request and result routes.
- `api/app.js` — service construction and route mounting.
- `api/server.js` — starts the classification worker.
- `src/agents/providers/groq-provider.js` — generic database-prompt model provider despite its legacy filename.
- `api/output-language.js` — prohibited-output enforcement used by model output.
- `api/tests/classification.test.js` — classification route, caching, candidate, and invalidation tests.
- `api/tests/groq-provider.test.js` — provider contract test.
- `api/tests/licence.test.js` — classification fixtures used by downstream licence tests.
- `db/migrations/004_tenant_tables.sql` — product and classification storage.
- `db/migrations/017_classification_pipeline_contract.sql` — staged classification contract and provenance.
- `db/migrations/018_classification_reference_data.sql` — ECCN reference data and classifier setup.
- `db/migrations/019_classifier_extraction_model_id.sql` — extraction model/version configuration.
- `db/migrations/023_product_eccn_management.sql` — product/ECCN lifecycle management.
- `db/seed/seed_009_agents.sql` — agent catalogue entry.
- `db/seed/seed_010_agent_versions.sql` — prompts and versions.
- `db/seed/seed_demo.sql` — demo classification fixtures.
- `client/src/components/ClassificationResult.jsx` — result presentation.
- `client/src/pages/NewCase.jsx` — product intake.
- `client/src/pages/CaseDetail.jsx` — result and state presentation.
- `client/src/pages/admin/ProductECCN.jsx` — platform product/ECCN management.

### Remaining work

- Retire or clearly deprecate the unused draft `CLASSIFY` version.
- Add a single explicit business-agent identity that maps to the two live stages.
- Automatically trigger classification after successful screening if that is the intended business workflow.
- Add a durable failure/retry/dead-letter operational view.
- Validate live Anthropic calls in an environment with fresh reference data.

### Deviations, compromises, and shortcuts

- The seeded business agent is `CLASSIFY`, but runtime uses two different codes.
- The provider filename says “Groq” while current records use Anthropic.
- More than one extraction version is marked published; runtime chooses the latest published row.
- The classifier is worker-polled rather than event-driven.
- Product management and classification share a mutable operational surface, while published control-list snapshots are protected by successor-version forking.

---

## 4. Agent 2 — Sanctions & Denied-Party Screening

### Status

**Built, but new live case submissions are operationally blocked by missing BIS list versions.**

### Business purpose

Screen every case party and beneficial owner against required sanctions and denied-party lists, using deterministic and reproducible name matching. Preserve exact list/version evidence, apply tenant thresholds, route uncertain results to review, and permanently block confirmed blocking matches.

### Role/prompt configuration

This capability is deterministic and must make no model call. A `SANCTIONS` catalogue record exists, but the runtime does not load an agent version.

### Inputs

- Case and tenant.
- Parties and beneficial owners.
- Names, scripts, countries, and transliteration variants.
- Active/fresh list versions.
- Tenant thresholds.
- Blocking/non-blocking source configuration.
- Country embargo and licence-reference data.

### Deterministic service calls

`api/sanctions.js` calls the external Python matching service `/screen` with name, script, and country. The service normalizes names, generates variants, retrieves capped candidates, calculates deterministic similarity, and returns evidence.

### Outputs

- Per-party/source result: `CLEAR`, review outcome, or `CONFIRMED_HIT`.
- Top score.
- Matched list entry and triggering variant.
- Source and list-version provenance.
- Screening timestamp.
- Case state: `SCREENING`, `REVIEW_REQUIRED`, or permanently `BLOCKED`.
- Audit evidence and ingestion/re-screen flags.

### Files belonging to this capability

- `api/sanctions.js` — screening orchestration, freshness checks, thresholds, persistence, and case blocking.
- `api/cases.js` — case submission and screening response.
- `api/app.js` — route/service mounting.
- `services/matching/app.py` — matching HTTP service.
- `services/matching/service.py` — deterministic matching logic.
- `services/matching/repository.py` — candidate retrieval.
- `services/matching/normalise.py` — deterministic name normalization.
- `services/matching/variants.py` — transliteration and variant generation.
- `services/matching/tests/test_screening.py` — matching correctness.
- `services/matching/tests/test_performance.py` — performance gate.
- `services/matching/tests/support.py` — test repository/data support.
- `api/tests/integration.test.js` — tenant-screening integration coverage.
- `api/tests/workflow.test.js` — permanent-block and workflow tests.
- `jobs/ingest/index.js` — list ingestion entry point.
- `jobs/ingest/repository.js` — version activation, deltas, and re-screen cascade.
- `jobs/ingest/parsers.js` — list parsers.
- `jobs/ingest/test/run-integration.js` — ingestion integration test.
- `src/services/scheduler.js` — ingestion schedule loading and execution.
- `db/migrations/002_reference_tables.sql` — source/list/entry schema.
- `db/migrations/006_audit_tables.sql` — screening evidence/audit linkage.
- `db/migrations/009_partition_row_level_security.sql` — result partitioning and RLS.
- `db/migrations/011_sanctions_agent_entitlements.sql` — catalogue and plan entitlement.
- `db/migrations/016_control_list_versioning.sql` — list versioning.
- `db/seed/seed_002_list_sources.sql` — source catalogue.
- `db/seed/seed_009_agents.sql` — agent catalogue.
- `client/src/components/ScreeningResult.jsx` — result display.
- `client/src/components/PartySearch.jsx` — party input/search.
- `client/src/pages/NewCase.jsx` — case parties.
- `client/src/pages/CaseDetail.jsx` — screening result and block state.

### Remaining work

- Complete BIS DPL, Entity List, and UVL ingestion and activate their first versions.
- Add a readiness/health gate that exposes missing mandatory versions before users submit.
- Decide whether a non-blocking source with no version should block the entire case.
- Re-run the full live API trace once all required sources are current.
- Reconcile re-screen behavior: ingestion verification showed an approved case marked `requires_rescreen=true`, while an open screening case remained false.

### Deviations, compromises, and shortcuts

- `SANCTIONS` is a catalogue identity, not a versioned executable agent.
- Runtime defaults to all active sources because `requiredListSources` is not populated by `api/config.js`.
- Operational readiness is not separated from request-time failure; users discover missing lists on submit.
- The platform currently has OFAC data but no active BIS versions.

---

## 5. Agent 3 — End User Assessment

### Status

**Built.** It executes as an internal stage of licence determination rather than a separately routable agent.

### Business purpose

Assess concern associated with the declared end user while keeping verified facts, client assertions, information gaps, concerning signals, and mitigating signals separate. It produces decision support, not a final compliance conclusion.

### Role/prompt configuration

- Published `END_USER` version.
- Anthropic `claude-sonnet-4-6`, temperature `0`.
- Prompt requires a bounded 0–100 concern score and structured evidence categories.
- Prohibited clearance-style language is rejected.

### Inputs

- Case.
- Destination country.
- Parties and beneficial owners.
- Screening evidence.
- Red flags.
- Available confirmed document evidence.

### Model call

`api/licence.js` invokes the provider with the published END_USER prompt and the assembled case context.

### Outputs

- Separate `assessment_results` row with `assessment_type='END_USER'`.
- Concern score.
- Confidence.
- Reasoning.
- Verified facts.
- Client-asserted facts.
- Information gaps.
- Concerning and mitigating signals.
- “Would resolve concern” actions.
- Review-required flag.
- Agent-version provenance and audit event.

### Files belonging to this capability

- `api/licence.js` — context assembly, END_USER invocation, and persistence.
- `api/licence-rules.js` — END_USER normalization, validation, and review rule.
- `src/agents/licence-determination-agent.js` — adapter that creates the combined service.
- `src/agents/providers/groq-provider.js` — prompt/model invocation.
- `api/output-language.js` — prohibited-language enforcement.
- `api/cases.js` — licence-determination endpoint.
- `api/app.js` — service construction.
- `api/tests/licence.test.js` — END_USER fixtures, validation, persistence, and downstream assertions.
- `api/tests/integration.test.js` — integrated assessment assertions.
- `db/migrations/004_tenant_tables.sql` — assessment schema.
- `db/seed/seed_009_agents.sql` — agent catalogue.
- `db/seed/seed_010_agent_versions.sql` — prompt/version.
- `db/seed/seed_demo.sql` — demo assessment data.
- `client/src/components/AssessmentResult.jsx` — result rendering.
- `client/src/pages/CaseDetail.jsx` — result display.

### Remaining work

- Expose a dedicated rerun/version-comparison operation if business users need independent reassessment.
- Add golden-set and drift reporting to the admin UI.
- Add richer external business-data evidence only with controlled, attributable sources.

### Deviations, compromises, and shortcuts

- No standalone endpoint or scheduler exists; it always runs inside LICENCE.
- END_USER and END_USE execute sequentially even though they are logically independent.
- Document evidence is limited to stored/confirmed metadata because Document Intelligence is not implemented.

---

## 6. Agent 4 — End Use Assessment

### Status

**Built.** It executes as an internal stage of licence determination.

### Business purpose

Assess whether the declared end use is plausible, identify intermediary behavior and information gaps, and detect catch-all concerns. The declared end-use text must be preserved verbatim in the assessment reasoning.

### Role/prompt configuration

- Published `END_USE` version.
- Anthropic `claude-sonnet-4-6`, temperature `0`.
- Prompt requires the declared end use to be quoted exactly.
- Catch-all findings require a regulatory basis.

### Inputs

- Case and exact declared end-use text.
- Destination.
- Parties/owners.
- Products and classifications.
- Screening results.
- Red flags.
- Confirmed document metadata.

### Model call

`api/licence.js` invokes the provider after END_USER completes.

### Outputs

- Separate `assessment_results` row with `assessment_type='END_USE'`.
- Plausibility score.
- Reasoning containing the exact declared end use.
- Catch-all triggered/not triggered.
- Catch-all regulatory basis.
- Intermediary signal/basis.
- Implausibility signals.
- “Would resolve concern” actions.
- Review-required flag.
- Agent provenance and audit event.

### Files belonging to this capability

- `api/licence.js` — context, model invocation, and persistence.
- `api/licence-rules.js` — END_USE normalization, verbatim-text enforcement, and catch-all rules.
- `src/agents/licence-determination-agent.js` — combined-service adapter.
- `src/agents/providers/groq-provider.js` — model invocation.
- `api/output-language.js` — prohibited-language enforcement.
- `api/cases.js` — licence route.
- `api/app.js` — service construction.
- `api/tests/licence.test.js` — END_USE and catch-all tests.
- `api/tests/integration.test.js` — integrated assertions.
- `db/migrations/004_tenant_tables.sql` — assessment schema and case end-use fields.
- `db/seed/seed_009_agents.sql` — catalogue.
- `db/seed/seed_010_agent_versions.sql` — prompt/version.
- `db/seed/seed_demo.sql` — demo results.
- `client/src/components/AssessmentResult.jsx` — result renderer.
- `client/src/pages/CaseDetail.jsx` — result display.

### Remaining work

- Run END_USER and END_USE concurrently after shared context is loaded.
- Add a dedicated reassessment/version-comparison operation.
- Add structured end-use taxonomies and evidence links where business policy requires them.

### Deviations, compromises, and shortcuts

- It is not independently routable.
- It runs sequentially after END_USER.
- Catch-all assessment is model-produced and then deterministically enforced downstream; there is no separate legal-rule knowledge service.

---

## 7. Agent 5 — Risk Assessment

### Status

**Built as deterministic source code.** A published `RISK` version is loaded for provenance, but there is no model call.

### Business purpose

Combine separate end-user, end-use, screening, red-flag, and destination signals into an explainable risk score while giving deterministic hard-block rules precedence over weighted scoring.

### Role/configuration

- `RISK` version 1 is published as provider `DETERMINISTIC`.
- Component weights and severities come from database configuration.
- Hard rules include confirmed blocking sanctions hits, comprehensive embargo, and any fired case rule.

### Inputs

- END_USER score/review flag.
- END_USE score/review/catch-all flags.
- Screening statuses.
- Open red flags and severity.
- Destination diversion risk.
- Case fired-rule code.
- Database-configured component weights and severities.

### Calls

No model or external service call. `calculateRisk` computes the result in-process.

### Outputs

- Separate `assessment_results` row with `assessment_type='RISK'`.
- 0–100 score.
- Hard-block rule or null.
- Review-required flag.
- Deterministic reasoning.
- Component values and weights.
- Agent-version provenance and audit event.

### Files belonging to this capability

- `api/licence.js` — loads risk configuration, invokes calculation, and persists result.
- `api/licence-rules.js` — deterministic risk calculation and hard-rule precedence.
- `api/workflow.js` — downstream decision guards that consume risk/blocking state.
- `api/cases.js` — licence and final decision routes.
- `api/tests/licence.test.js` — weighted score and hard-rule tests.
- `api/tests/integration.test.js` — integrated risk assertions.
- `api/tests/workflow.test.js` — downstream approval/block behavior.
- `db/migrations/003_config_tables.sql` — agent/plan configuration.
- `db/migrations/004_tenant_tables.sql` — assessment and red-flag schema.
- `db/seed/seed_009_agents.sql` — catalogue.
- `db/seed/seed_011_licence_configuration.sql` — weights, severities, and plan access.
- `db/seed/seed_demo.sql` — demo risk results.
- `client/src/components/AssessmentResult.jsx` — risk result renderer.
- `client/src/pages/CaseDetail.jsx` — result display.

### Remaining work

- Add administrative versioning/publication controls for risk configuration.
- Add regression/golden-set reporting for score changes.
- Add threshold-specific business workflow actions if required.

### Deviations, compromises, and shortcuts

- The “agent” is a deterministic function rather than an independent service.
- A database agent version exists mainly for attribution; calculation logic itself is deployed with source code.
- Risk weights are not represented as an immutable effective-dated policy snapshot in the persisted result beyond copied signal data.

---

## 8. Agent 6 — Licence Decision

### Status

**Built.**

### Business purpose

Determine whether the transaction appears to require a licence, whether a fully evidenced exception is available, or whether the transaction is prohibited. It must preserve regulatory basis, evaluate every exception condition, and avoid unsupported clearance language.

### Role/prompt configuration

- Published `LICENCE` version.
- Anthropic `claude-sonnet-4-6`, temperature `0`.
- Prompt is loaded from the database.
- Allowed business outcomes are:
  - `NO_LICENCE_APPARENT`
  - `EXCEPTION_AVAILABLE`
  - `LICENCE_REQUIRED`
  - `PROHIBITED`

### Inputs

- Product classifications and completeness.
- END_USER assessment.
- END_USE assessment and catch-all state.
- Deterministic RISK assessment.
- Screening results.
- Destination/country rules.
- Applicable licence exceptions and all conditions.
- Confirmed document evidence references.

### Model call

The model evaluates licensing outcome and every supplied exception condition. Source code then overrides unsafe or unsupported conclusions:

- Catch-all trigger forces `LICENCE_REQUIRED`.
- Controlled item plus `NO_LICENCE_APPARENT` forces `LICENCE_REQUIRED`.
- Incomplete classification blocks clearance-style outcomes.
- Exception availability is accepted only if every condition is evidenced as `MET`.
- A hard block creates deterministic `PROHIBITED` without a model call.

### Outputs

- `licence_determinations` row.
- Database outcome: `NLR`, `EXCEPTION`, `REQUIRED`, or `PROHIBITED`.
- Regulatory basis.
- Exception code or null.
- Required authority/documents.
- Reasoning.
- Condition evaluations with `MET`, `UNMET`, or `UNVERIFIABLE`.
- Catch-all override state.
- Agent-version provenance and audit events.

### Files belonging to this capability

- `api/licence.js` — complete runtime, database prompt resolver, context, persistence, and audit.
- `api/licence-rules.js` — output normalization, deterministic overrides, evidence checks, and prohibited outcomes.
- `src/agents/licence-determination-agent.js` — service adapter.
- `src/agents/providers/groq-provider.js` — model provider.
- `api/output-language.js` — prohibited-language scan.
- `api/cases.js` — request and result endpoints.
- `api/app.js` — service construction.
- `api/tests/licence.test.js` — separate assessments, catch-all override, exception evidence, and rollback tests.
- `api/tests/integration.test.js` — end-to-end API assertions.
- `db/migrations/003_config_tables.sql` — plans/agents/configuration.
- `db/migrations/004_tenant_tables.sql` — assessments, determinations, conditions, and red flags.
- `db/migrations/011_sanctions_agent_entitlements.sql` — shared entitlement foundation.
- `db/migrations/017_classification_pipeline_contract.sql` — classification prerequisite/provenance.
- `db/seed/seed_009_agents.sql` — agent catalogue.
- `db/seed/seed_010_agent_versions.sql` — initial prompt/version.
- `db/seed/seed_011_licence_configuration.sql` — licence prompt, rules, exceptions, and plan access.
- `client/src/components/DeterminationResult.jsx` — determination display.
- `client/src/pages/CaseDetail.jsx` — request/result presentation.

### Remaining work

- Add automatic invocation after prerequisites reach a valid state.
- Add a controlled regulator/legal content update workflow and regression suite.
- Add version comparison and explicit supersession of previous determinations.
- Add stronger document-evidence integration after Agent 7 is complete.

### Deviations, compromises, and shortcuts

- One service owns four business agents.
- Licence evaluation is requested by the client, not automatically orchestrated.
- Exception evidence can only reference already confirmed document records; document contents are not extracted or semantically verified.
- Required authority may be null in persisted results.

---

## 9. Agent 7 — Document Intelligence

### Status

**Partially built. No live document-intelligence model execution exists.**

### Business purpose

Intended purpose: ingest trade documents, extract structured facts with page-level provenance, support human confirmation, compare documents for inconsistencies, generate controlled documents, and feed confirmed evidence into compliance assessments.

### Role/prompt configuration

- `DOCUMENT` version 1 exists in draft.
- Anthropic `claude-haiku-4-5-20251001`.
- Prompt requires structured extraction, provenance, and no inference.
- Because the version is draft and no caller exists, this prompt is not executed.

### Current inputs

- Case ID.
- Document type.
- Object-storage key.
- SHA-256.
- Uploaded-by user.

### Current calls

No model call. No OCR/parser call. No object-storage content retrieval is present in the reviewed runtime.

### Current outputs

- Stored `case_documents` metadata.
- List/read API response.
- Audit event for upload.
- Client upload/reset UI behavior.

### Files belonging to this capability

- `api/documents.js` — metadata upload/list routes and audit integration.
- `api/cases.js` — case context consumed by licence processing.
- `api/app.js` — document route mounting.
- `api/tests/integration.test.js` — document API integration coverage.
- `db/migrations/004_tenant_tables.sql` — document metadata schema.
- `db/seed/seed_009_agents.sql` — agent catalogue.
- `db/seed/seed_010_agent_versions.sql` — draft prompt/version.
- `client/src/components/DocumentUpload.jsx` — upload UI and reset behavior.
- `client/src/pages/CaseDetail.jsx` — document list/display and licence context.

### Remaining work

- Secure object upload/download and malware/type/size validation.
- OCR and native document parsing.
- Page/bounding-box provenance.
- Structured fact extraction using the database prompt.
- Confidence and information-gap outputs.
- Human confirmation/rejection workflow with role checks.
- Contradiction checks across documents and case data.
- Controlled document generation and export.
- Retention/deletion controls for document binaries.
- Publish a validated DOCUMENT version only after golden-set verification.

### Deviations, compromises, and shortcuts

- The API records an object key but does not implement the intelligence pipeline.
- “Upload” is metadata persistence, not an end-to-end binary content workflow.
- Licence determination can see confirmed document metadata but not independently verified extracted facts.

---

## 10. Agent 8 — Audit & Compliance Monitoring

### Status

**Partially built. Audit infrastructure is substantial and live; there is no separate AUDIT agent execution path.**

### Business purpose

Provide a tamper-resistant history of who did what, when, to which case and tenant, under which agent/model/list/control-list versions. Intended monitoring scope also includes compliance drift, stale data, re-screen requirements, and operational exceptions.

### Role/prompt configuration

- `AUDIT` catalogue entry exists.
- No agent-version row and no model prompt.
- Runtime is deterministic infrastructure.

### Inputs

- Request/user/tenant/case metadata.
- Before/after state.
- Event type.
- Agent version.
- List/control-list version.
- API key/request identifiers.
- Ingestion deltas and affected cases.

### Calls

No model call. API middleware and services call `writeAudit`; ingestion writes audit/re-screen state. Admin routes query audit data.

### Outputs

- Append-only `audit_events`.
- State-transition evidence.
- Agent/list/control-list provenance.
- Admin audit views and CSV export.
- Re-screen flags after list changes.
- Monitoring-oriented dashboard data.

### Files belonging to this capability

- `api/audit.js` — append-only audit writer.
- `api/middleware.js` — request finalization and audit transaction coupling.
- `src/admin/audit-viewer.js` — tenant audit query service.
- `api/admin.js` — audit list/export and monitoring routes.
- `api/cases.js` — case event emission.
- `api/documents.js` — document event emission.
- `api/parties.js` — party event emission.
- `api/classification.js` — classification audit events.
- `api/licence.js` — assessment/determination audit events.
- `api/sanctions.js` — screening audit events.
- `jobs/ingest/repository.js` — ingestion, delta, and re-screen events.
- `src/services/scheduler.js` — ingestion schedule monitoring.
- `src/workflow/case-lifecycle.js` — alternate audited lifecycle abstraction, not wired live.
- `api/workflow.js` — live transition rules.
- `api/tests/integration.test.js` — audit and cascade assertions.
- `api/tests/workflow.test.js` — append-only and transition atomicity tests.
- `db/migrations/006_audit_tables.sql` — audit schema and append-only behavior.
- `db/migrations/009_partition_row_level_security.sql` — audit/result partitions and RLS.
- `db/migrations/021_platform_admin.sql` — platform dashboard/audit support.
- `db/migrations/021_platform_admin_role.sql` — platform audit access.
- `db/seed/seed_009_agents.sql` — catalogue.
- `client/src/pages/AdminDashboard.jsx` — monitoring and platform audit surface.
- `client/src/pages/Admin.jsx` — tenant administrative audit surface.

### Remaining work

- Implement a real monitoring service/agent with scheduled checks and alert lifecycle.
- Add explicit alerts for stale/missing lists, failed agent runs, model drift, queue age, and overdue re-screening.
- Remove `platform_admin` UPDATE privilege on `audit_events`; rely on SELECT plus controlled insertion if required.
- Wire one workflow implementation and remove or integrate the unused alternate lifecycle.
- Add retention partition maintenance and monitoring.

### Deviations, compromises, and shortcuts

- Audit is infrastructure, not an autonomous agent.
- Monitoring is spread across ingestion flags, reports, and dashboards.
- No alert acknowledgement, assignment, escalation, or SLA workflow exists.
- The platform admin database role has broader audit privilege than necessary, although triggers still reject mutation.

---

## 11. Agent 9 — Compliance Intelligence & Reporting

### Status

**Partially built. Reporting queries and dashboards exist; no INTELLIGENCE agent or model execution exists.**

### Business purpose

Provide management insight across tenants and cases: volumes, outcomes, sanctions hits, workflow duration, tenant usage, operational health, and trends. Intended future scope includes pattern detection, periodic self-assessment, and regulator-ready evidence packages.

### Role/prompt configuration

- `INTELLIGENCE` catalogue entry exists.
- No agent version, prompt, provider, or executable runtime.

### Inputs

- Tenant/case/audit/screening/classification/licence data.
- Date ranges and dashboard filters.
- Platform-admin identity.

### Current calls

No model call. `api/admin.js` executes platform-scoped SQL reporting queries under the platform transaction.

### Current outputs

- Outcomes report.
- Sanctions-hit report.
- Workflow-time report.
- Tenant-summary report.
- Tenant usage and platform metrics.
- Audit export.
- SUPER_ADMIN dashboard and administrative reporting UI.

### Files belonging to this capability

- `api/admin.js` — platform dashboard, tenant usage, reports, audit export, agent/model administration, product/ECCN administration.
- `api/app.js` — admin route mounting.
- `api/tests/platform-admin.test.js` — platform authorization and administrative coverage.
- `src/admin/audit-viewer.js` — supporting audit query service.
- `db/migrations/021_platform_admin.sql` — platform dashboard/reporting support.
- `db/migrations/021_platform_admin_role.sql` — platform role grants.
- `db/migrations/022_platform_admin_tenantless.sql` — tenantless platform-admin support.
- `db/migrations/023_product_eccn_management.sql` — cross-tenant read support for Product/ECCN administration.
- `db/seed/seed_009_agents.sql` — INTELLIGENCE catalogue record.
- `client/src/pages/AdminDashboard.jsx` — SUPER_ADMIN dashboard shell/navigation and reports.
- `client/src/pages/Admin.jsx` — tenant administrative reporting.
- `client/src/pages/admin/ProductECCN.jsx` — product/ECCN management intelligence surface.
- `client/src/components/AgentMonitor.jsx` — agent-run monitoring presentation.

### Remaining work

- Define and publish an INTELLIGENCE version only if a model is genuinely required.
- Implement trend/anomaly jobs and attributable findings.
- Add scheduled management reports and controlled export packages.
- Add drill-down from aggregate metrics to immutable evidence.
- Add data-quality warnings and explicit denominator/method definitions.
- Add regulator-ready report templates and approval/versioning.
- Add performance/index verification for cross-tenant reporting at production scale.

### Deviations, compromises, and shortcuts

- The feature is SQL reporting and UI, not an analytical agent.
- No scheduled report generation or autonomous insight lifecycle exists.
- No per-case output exists for the end-to-end pipeline.
- Platform reporting is coupled into a very large `api/admin.js` module rather than a dedicated reporting service.

---

## 12. Exact live orchestration and data flow

### 12.1 Request and tenancy boundary

`api/server.js` → `api/app.js` → route middleware:

1. Verify bearer token/API key.
2. Resolve tenant.
3. Open tenant transaction and set tenant context.
4. Resolve subscription and plan.
5. Check agent entitlement when a route declares one.
6. Check user role.
7. Execute route logic.
8. Write audit event and commit, or roll back on failure.

### 12.2 Case-level sequence

```text
POST /cases
  -> DRAFT case + case parties + tenant product(s)

POST /cases/:id/submit
  -> transition guard
  -> sanctions freshness check
  -> deterministic matching for parties/owners
  -> screening_results + audit
  -> SCREENING / REVIEW_REQUIRED / BLOCKED

POST /cases/:id/classify
  -> classification_jobs QUEUED or cached result

classification worker
  -> CLASSIFIER_EXTRACTION model
  -> deterministic ECCN candidate filter
  -> CLASSIFIER_REASONING model
  -> classification_results + agent runs + audit

POST /cases/:id/licence-determination
  -> load complete context
  -> END_USER model
  -> END_USE model
  -> deterministic RISK
  -> hard block? deterministic PROHIBITED : LICENCE model
  -> assessments + determination + condition evaluations + audit

POST /cases/:id/decision
  -> compliance-officer-only guards
  -> immutable block rules
  -> APPROVED or BLOCKED + audit
```

### 12.3 What is not orchestrated

- Document extraction.
- Audit “agent” analysis.
- Compliance Intelligence agent analysis.
- Automatic transition from screening to classification.
- Automatic invocation of licence determination.
- Parallel END_USER/END_USE execution.
- A unified per-agent run graph visible to the case.

---

## 13. End-to-end test-case trace

### 13.1 Live production-configuration trace

**Test case**

- Case reference: generated `REPORT-TRACE-*`.
- Tenant: Gulf Trade Solutions LLC.
- Destination: United Arab Emirates.
- End user: Emirates Process Industries FZCO.
- Product: M8 stainless steel hex bolts.
- Declared end use: routine maintenance of commercial warehouse conveyor equipment.

**Step 1 — case creation**

`POST /api/v1/cases`

Result:

```json
{
  "http_status": 201,
  "case_id": "05056afd-71fe-475b-84fb-bde43138c488",
  "status": "DRAFT",
  "product_ids": ["a83c30ef-47a9-435a-b903-1d7ab34f9cfb"]
}
```

The case, case-party association, product, case-product snapshot, and creation audit event were committed.

**Step 2 — submission/sanctions entry**

`POST /api/v1/cases/05056afd-71fe-475b-84fb-bde43138c488/submit`

Actual result:

```json
{
  "http_status": 503,
  "error": {
    "code": "STALE_REFERENCE_DATA",
    "details": {
      "sources": [
        {"source_code": "BIS_DPL", "fetched_at": null},
        {"source_code": "BIS_ENTITY", "fetched_at": null},
        {"source_code": "BIS_UVL", "fetched_at": null}
      ]
    }
  }
}
```

**Agent outputs for this live test case**

| Agent | Actual output |
|---|---|
| Product Classification | Not executed; case remained `DRAFT` after submit rollback |
| Sanctions Screening | Failed closed before matching because required active versions were absent |
| End User | Not executed |
| End Use | Not executed |
| Risk | Not executed |
| Licence | Not executed |
| Document Intelligence | No execution path |
| Audit & Monitoring | CASE_CREATED audit committed; failed submit transaction rolled back |
| Compliance Intelligence | No per-case agent execution |

This is the honest current full-pipeline result. Producing downstream outputs for this case would require changing operational list state or bypassing the fail-closed gate, neither of which was done.

### 13.2 Persisted downstream integration evidence

To show the implemented downstream output contracts without claiming the production trace succeeded, the latest completed licence integration case was inspected.

**Case**

- State: `SCREENING`.
- Destination: AE.
- Declared end use: `Civilian navigation system integration.`
- Screening: `CLEAR`, score `0`, source `OFAC_CONSOLIDATED`.
- Classification: `CLASSIFIED`, ECCN `7A003`, confidence `95`, human review false.

**END_USER output**

```json
{
  "score": 20,
  "requires_review": false,
  "confidence_in_assessment": 88,
  "reasoning": "The supplied entity evidence supports a low concern score while preserving the distinction between verified and client-asserted facts.",
  "information_gaps": []
}
```

**END_USE output**

```json
{
  "score": 25,
  "requires_review": false,
  "catchall_triggered": "NOT_TRIGGERED",
  "appears_to_be_intermediary": false,
  "declared_end_use_verbatim": "Civilian navigation system integration."
}
```

**RISK output**

```json
{
  "score": 19.75,
  "hard_rule": null,
  "weighted_scoring_applied": true,
  "components": {
    "end_user": 20,
    "end_use": 25,
    "screening": 0,
    "red_flags": 0,
    "destination": 40
  },
  "weights": {
    "end_user": 0.35,
    "end_use": 0.35,
    "screening": 0.1,
    "red_flags": 0.1,
    "destination": 0.1
  }
}
```

**LICENCE output**

```json
{
  "outcome": "REQUIRED",
  "exception_code": null,
  "regulatory_basis": "EAR licence exception STA",
  "reasoning": "The supplied exception cannot be treated as available because every condition was not evidenced as MET. Licence exception STA was assessed against each supplied condition."
}
```

**Audit output**

The case recorded:

- `END_USER_ASSESSMENT_RECORDED`
- `END_USE_ASSESSMENT_RECORDED`
- `RISK_ASSESSMENT_RECORDED`
- `LICENCE_DETERMINATION_RECORDED`
- `LICENCE_DETERMINATION_REQUESTED`

Each assessment/determination event preserved the applicable agent-version ID.

**Important limitation:** This was integration-test data using deterministic model fixtures and pre-seeded screening/classification records. It demonstrates current persistence, validation, deterministic overrides, and audit behavior; it is not evidence that the live external model and sanctions pipeline completed end to end.

---

## 14. Verification evidence

### 14.1 Automated suites

| Check | Result |
|---|---|
| `npm run test:api` | **PASS — 13/13 tests** |
| `npm run test:ingest` | **PASS** |
| `python3 -m unittest discover -s services/matching/tests -v` | **PASS — 6/6 tests** |
| `npm run client:build` | **PASS** |

### 14.2 Matching performance and quality

- Six-party screening against 10,010 indexed names: **0.683 seconds**.
- Required target: under 3 seconds.
- Test name groups had minimum scores from **91.67 to 100**.
- Arabic transliteration retrieval, normalization, global candidate cap, and evidence output passed.

### 14.3 Ingestion behavior

- First list load: `UPDATED`.
- Identical second load: `UNCHANGED`.
- Changed source load: `UPDATED`.
- Exactly one non-failed active lineage in the test.
- Missing fixture: recorded `FAILED` while preserving the previous active version.
- Approved-case cascade marked re-screen required.

### 14.4 Tenant isolation

- All 32 inspected tenant-bearing tables had RLS enabled and forced.
- `assessment_results` has a unique constraint over `(case_id, assessment_type)`, preserving separate END_USER, END_USE, and RISK rows.
- API tests verify cross-tenant protection.

### 14.5 Workflow/audit integrity

- Approval without screening and classification is rejected.
- Confirmed sanctions match cannot be overridden by any role.
- Audit write occurs before state update.
- State update rolls back when audit write fails.
- Audit UPDATE and DELETE are rejected.

### 14.6 Static scans

**Pass**

- No production source matched the prohibited clearance phrases:
  - “no licence is required”
  - “is compliant”
  - “you may proceed”
  - “the party is clean”
- No hardcoded production system prompt was found.

**Finding**

- `client/src/lib/auth.js` stores access and refresh tokens in `localStorage`.
- `client/src/pages/AdminDashboard.jsx` stores only theme preference in `localStorage`.
- One inline `system_prompt` string exists in `api/tests/groq-provider.test.js`; it is a test fixture, not production runtime.

### 14.7 Build/runtime

- API workflow running.
- Matching workflow running.
- Client workflow running.
- Client production build completed successfully.
- Live API case creation returned 201.
- Live API submission failed closed as designed when required list data was absent.

---

## 15. Priority implementation gaps

### Critical operational gaps

1. Complete and activate BIS list ingestion so new cases can leave DRAFT.
2. Move authentication credentials out of browser `localStorage` to a secure session design.
3. Add operational readiness reporting before users submit cases.

### Core product gaps

4. Implement Document Intelligence end to end.
5. Introduce an explicit case orchestrator or workflow engine.
6. Add a real monitoring/alert lifecycle around failures, stale lists, drift, and re-screening.
7. Define whether Compliance Intelligence remains deterministic reporting or becomes a versioned analytical agent.

### Architecture and governance gaps

8. Reconcile `CLASSIFY` with the two live classifier stages.
9. Reconcile the unused `src/workflow/case-lifecycle.js` with live `api/workflow.js`.
10. Reduce `platform_admin` privileges on append-only audit data.
11. Add immutable/effective-dated risk-policy versioning.
12. Add production-scale report query/index verification.

## 16. Overall conclusion

The platform is beyond a prototype in its core controls: deterministic sanctions logic, staged classification, separate assessments, hard-rule precedence, licensing overrides, RLS, immutable audit behavior, and a usable React administration surface are all real and verified.

It should not yet be described externally as a fully operating nine-agent platform. A more accurate description is:

> A multi-tenant trade-compliance platform with six implemented analytical/control capabilities, a strong audit and reporting foundation, and three partially implemented agent domains, currently blocked from new live case screening until all active sanctions sources have current versions.
