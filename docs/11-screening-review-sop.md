# Screening Review & Case Flow — Standard Operating Procedure

For onboarding: compliance staff (what you do and when) and developers (where each step
lives in code). This is the authoritative sequence from case submission to decision, with
the two human gates and the sanctions false-positive adjudication spelled out.

---

## 1. The pipeline at a glance

A submitted case runs nine agents in a fixed order, orchestrated by `api/orchestrator.js`.
Two points require a human; everything else is automatic.

```
Submit
  │
  ▼
① Document Extraction ─► ② Sanctions Screening ─┐
                                                 │ potential hit(s)?
                                                 ▼
                                      ┌── GATE 1: SCREENING_REVIEW ──┐   (COMPLIANCE_OFFICER)
                                      │  false positive │ confirmed  │
                                      └────────┬────────┴─────┬──────┘
                                   cleared → re-run      confirmed → BLOCKED (end)
                                               │
                                               ▼
③ Classification (ECCN/HS/EAR99) ─► ④ End-User ─► ⑤ End-Use ─► ⑥ Red-Flag ─►
⑦ Catch-All ─► ⑧ Licence Requirement ─► ⑨ Unified Risk Score & Recommendation
                                               │
                                risk ≥ CECO threshold?
                                      ┌────────┴────────┐
                                      ▼                 ▼
                       GATE 2: AWAITING_CECO_REVIEW   PENDING_DECISION
                          (COMPLIANCE_ADMIN / CECO)
                                      │
                                      ▼
                             APPROVED / BLOCKED
```

Agent-by-agent detail is in `02-nine-agents.md`; the full state machine is in
`04-functional-spec.md` §state-machine.

---

## 2. Gate 1 — Sanctions screening review (false-positive adjudication)

**Why it exists.** Name screening against OFAC SDN and other lists is deliberately fuzzy —
it matches on name similarity, so an unrelated party sharing a name with a sanctioned
entity surfaces as a `POTENTIAL_HIT`. A human must decide: real match or false positive.
Automating this away would either block legitimate trade or wave through real hits.

**Who acts.** `COMPLIANCE_OFFICER` only. (CECO/admin cannot self-clear — this is the first
leg of four-eyes; the CECO attests later at Gate 2.)

**When.** The case parks in state `SCREENING_REVIEW` whenever screening produces any
`POTENTIAL_HIT`. It will not advance until the officer rules.

**How (UI).** On the case page, the screening card lists each potential hit with its match
score and the matched list entity. The officer reviews, enters a rationale, and clicks:
- **"False Positive — continue"** → decision `FALSE_POSITIVE_CONFIRMED`
- **"Confirm Sanctions Hit"** → decision `SANCTIONS_HIT_CONFIRMED`

**How (API).** `POST /api/v1/cases/:id/sanctions-review` with
`{ "decision": "FALSE_POSITIVE_CONFIRMED" | "SANCTIONS_HIT_CONFIRMED", "rationale": "…" }`.
Rationale is mandatory. One call adjudicates **all** of the case's potential hits (route in
`api/cases.js` ~L1718). Decisions are written to `screening_review_decisions`, keyed by
`case_id + party_id + matched_entry_id + source_code`.

**What happens next:**

| Decision | Case state | Effect |
|---|---|---|
| `FALSE_POSITIVE_CONFIRMED` | → `SCREENING` (re-orchestrated) | Hit is treated as cleared; pipeline continues to classification. |
| `SANCTIONS_HIT_CONFIRMED` | → `BLOCKED` (terminal) | Hard stop. No override available. |

**What "cleared as false positive" means downstream (important).** Once an officer confirms
a false positive, that party+source hit must stop driving risk. The pipeline enforces this in
**one place**: `loadContext` in `api/licence.js` excludes any screening row that has a
`FALSE_POSITIVE_CONFIRMED` decision (same predicate the orchestrator's re-screening skip and
`api/sanctions.js` use). Because every downstream agent (End-User, End-Use, Risk, Licence)
and the final recommendation read that one `context.screenings` array, a cleared hit no
longer inflates risk, no longer forces a `PROHIBITED` licence outcome, and no longer locks
the case. The raw `screening_results` rows and the decisions themselves are **never deleted** —
they remain for audit.

> A cleared false positive lifts only the *sanctions* block. If the case still carries
> genuine, non-sanctions risk (e.g. a high-risk end-user certificate), it will still route
> to CECO at Gate 2 — it does not auto-approve.

---

## 3. Gate 2 — CECO review

**Why it exists.** When the unified risk score meets or exceeds the CECO threshold (default
70), a senior officer must personally sign off. Under the BAFA ICP / §18/19 AWG framing this
is a personal-liability attestation.

**Who acts.** `COMPLIANCE_ADMIN` (the CECO).

**When.** State `AWAITING_CECO_REVIEW`, set by the orchestrator when
`risk_score ≥ ceco_review_threshold`.

**How.** The case page shows the AI Unified Recommendation (risk score, risk level, licence
outcome, reasoning, evidence refs). The CECO records their decision via the CECO review form
(`POST /api/v1/cases/:id/ceco-review`). Outcome moves the case to `APPROVED` or `BLOCKED`.

---

## 4. States

| State | Meaning | Who moves it |
|---|---|---|
| `DRAFT` | Being prepared / amended | Initiator |
| `SCREENING` | Screening running (or re-running after a false-positive clear) | System |
| `SCREENING_REVIEW` | **Gate 1** — potential hits await officer adjudication | COMPLIANCE_OFFICER |
| `CLASSIFYING` → assessments | Agents ③–⑨ running | System |
| `AWAITING_CECO_REVIEW` | **Gate 2** — risk ≥ threshold, CECO sign-off required | COMPLIANCE_ADMIN |
| `PENDING_DECISION` | Below threshold, ready for routine decision | COMPLIANCE_OFFICER |
| `APPROVED` / `BLOCKED` / `CLOSED` | Terminal | — |
| `FAILED` | Pipeline error; amend + resubmit | — |

A case can be returned to `DRAFT` with `PATCH /cases/:id/amend` (clears derived results and
prior screening-review decisions) and resubmitted.

---

## 5. Audit guarantees

Every state change and agent output is written to `audit_events` as a hash-chained,
tamper-evident (WORM) record (`api/audit.js`, `writeAudit`). The screening review decision,
its rationale, and the officer identity are all captured. The live case monitor is notified
via a lightweight `pg_notify` payload (slimmed to stay under Postgres's 8000-byte NOTIFY cap —
the full record is always re-fetchable from `audit_events` by id).

---

## 6. Developer notes — where things live

| Concern | File / symbol |
|---|---|
| Orchestration order, state transitions, recommendation | `api/orchestrator.js` |
| Screening-review route (Gate 1) | `api/cases.js` → `POST /:id/sanctions-review` |
| False-positive filtering (single source of truth) | `api/licence.js` → `loadContext` screenings query |
| Deterministic sanctions block | `api/licence-rules.js`, `api/sanctions.js` |
| Re-screening skip for cleared hits | `api/orchestrator.js` (prior-screening check) |
| Recommended actions after recommendation | `src/services/recommendedActionsEngine.js` |
| Audit / WORM ledger + monitor notify | `api/audit.js` |
| Case page UI, gates, lock banner | `client/src/pages/CaseDetail.jsx` |

**Local verification loop** (drives the pipeline against the shared Supabase DB; dev routing
is Gemini-first):
1. `node api/server.js`; log in as `phase1-ceco@gulftrade.ae`.
2. Amend → submit, then `node --env-file .env scripts/trigger-orchestration.js <caseId>` → `SCREENING_REVIEW`.
3. `node --env-file .env scripts/clear-all-hits.js <caseId>` (records false positives, state → SCREENING).
4. `trigger-orchestration.js` again → expect `AWAITING_CECO_REVIEW` with a non-BLOCK recommendation (cleared hits no longer drive a sanctions block).
