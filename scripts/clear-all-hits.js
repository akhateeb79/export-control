'use strict';
// Simulate a COMPLIANCE_OFFICER confirming every potential sanctions match on a
// case as a false positive (bulk), so the pipeline can proceed past screening.
const crypto = require('node:crypto');
const { createPool } = require('../api/db');
const { loadConfig } = require('../api/config');

const caseId = process.argv[2];
const tenantId = process.argv[3] || '10000000-0000-4000-8000-000000000001';
if (!caseId) { console.error('usage: node clear-all-hits.js <caseId>'); process.exit(1); }

(async () => {
  const pool = createPool(loadConfig());
  // Officer user id for decided_by
  const off = await pool.query(
    "SELECT u.id FROM users u JOIN auth_credentials ac ON ac.user_id=u.id WHERE ac.email='officer1@gulftrade.ae' LIMIT 1"
  );
  const officerId = off.rows[0].id;

  const rows = await pool.query(
    `SELECT DISTINCT party_id, source_code, matched_entry_id
       FROM screening_results
      WHERE case_id=$1 AND tenant_id=$2 AND status IN ('POTENTIAL_HIT','POSSIBLE_HIT','CONFIRMED_HIT')
        AND matched_entry_id IS NOT NULL`,
    [caseId, tenantId]
  );
  console.log(`Clearing ${rows.rows.length} distinct matches as FALSE_POSITIVE...`);
  for (const r of rows.rows) {
    const sid = await pool.query(
      `SELECT id FROM screening_results WHERE case_id=$1 AND party_id=$2 AND matched_entry_id=$3 AND source_code=$4 ORDER BY screened_at DESC LIMIT 1`,
      [caseId, r.party_id, r.matched_entry_id, r.source_code]
    );
    await pool.query(
      `INSERT INTO screening_review_decisions
         (id, tenant_id, case_id, party_id, screening_result_id, matched_entry_id, source_code, decision, rationale, decided_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'FALSE_POSITIVE_CONFIRMED',$8,$9)
       ON CONFLICT (case_id, party_id, matched_entry_id, source_code)
       DO UPDATE SET decision='FALSE_POSITIVE_CONFIRMED', decided_by=EXCLUDED.decided_by, decided_at=now()`,
      [crypto.randomUUID(), tenantId, caseId, r.party_id, sid.rows[0].id, r.matched_entry_id, r.source_code,
       'Name-only fuzzy match against unrelated entity; no identifier corroboration. Bulk-confirmed false positive.', officerId]
    );
  }
  // Move case back to SCREENING so orchestration can re-run and proceed
  await pool.query("UPDATE compliance_cases SET state='SCREENING', fired_rule_code=NULL WHERE id=$1 AND tenant_id=$2", [caseId, tenantId]);
  console.log('All matches cleared; case set to SCREENING.');
  await pool.end();
})().catch((e) => { console.error('ERR:', e.message); process.exit(1); });
