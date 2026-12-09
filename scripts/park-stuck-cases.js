'use strict';
// Park old, genuinely-stuck cases so the orchestration recovery worker stops
// re-driving accumulated test data. Targets cases sitting in a transient state
// (SUBMITTED/SCREENING) that are older than a cutoff AND have had no audit
// activity for a while — i.e. abandoned, not actively processing.
//
// Dry-run by default (prints what WOULD change). Pass --apply to execute.
//
// Usage:
//   node --env-file .env scripts/park-stuck-cases.js                 # dry-run, >1 day old
//   node --env-file .env scripts/park-stuck-cases.js --apply         # execute
//   node --env-file .env scripts/park-stuck-cases.js --days 3 --apply
//   node --env-file .env scripts/park-stuck-cases.js --state CLOSED --apply
//   node --env-file .env scripts/park-stuck-cases.js --tenant <uuid> --apply
//
// Flags:
//   --apply            Perform the update (otherwise dry-run).
//   --days N           Only park cases created more than N days ago (default 1).
//   --stale-mins N     Require no audit activity in the last N minutes (default 10).
//   --state FAILED|CLOSED   Park state to set (default FAILED).
//   --tenant <uuid>    Restrict to one tenant.
//   --limit N          Cap the number parked in this run (default: no cap).

const { createPool } = require('../api/db');
const { loadConfig } = require('../api/config');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const APPLY = process.argv.includes('--apply');
const DAYS = Number(arg('--days', '1'));
const STALE_MINS = Number(arg('--stale-mins', '10'));
const PARK_STATE = String(arg('--state', 'FAILED')).toUpperCase();
const TENANT = arg('--tenant', null);
const LIMIT = arg('--limit', null);

if (!['FAILED', 'CLOSED'].includes(PARK_STATE)) {
  console.error(`Invalid --state "${PARK_STATE}". Use FAILED or CLOSED.`);
  process.exit(1);
}

(async () => {
  const pool = createPool(loadConfig());
  try {
    // Candidate selection mirrors the recovery worker's "stuck" definition, with
    // an added age cutoff so we only park clearly-abandoned cases.
    const where = `
      c.state IN ('SUBMITTED', 'SCREENING')
      AND c.created_at < now() - make_interval(days => $1::int)
      AND NOT EXISTS (
        SELECT 1 FROM audit_events a
         WHERE a.tenant_id = c.tenant_id AND a.case_id = c.id
           AND a.occurred_at > now() - make_interval(mins => $2::int)
      )
      ${TENANT ? 'AND c.tenant_id = $3::uuid' : ''}
    `;
    const params = [DAYS, STALE_MINS, ...(TENANT ? [TENANT] : [])];

    const summary = await pool.query(
      `SELECT c.state, count(*)::int AS n FROM compliance_cases c WHERE ${where} GROUP BY c.state ORDER BY c.state`,
      params
    );
    const total = summary.rows.reduce((s, r) => s + r.n, 0);

    console.log(`Cutoff: created > ${DAYS} day(s) ago, no audit activity in last ${STALE_MINS} min${TENANT ? `, tenant ${TENANT}` : ''}.`);
    console.log(`Candidates to park -> ${PARK_STATE}:`);
    summary.rows.forEach((r) => console.log(`  ${r.state.padEnd(10)} ${r.n}`));
    console.log(`  TOTAL      ${total}`);

    if (total === 0) { console.log('Nothing to do.'); return; }

    const sample = await pool.query(
      `SELECT c.case_ref, c.state, c.created_at FROM compliance_cases c WHERE ${where} ORDER BY c.created_at LIMIT 5`,
      params
    );
    console.log('Sample:');
    sample.rows.forEach((r) => console.log(`  ${r.case_ref}  ${r.state}  ${new Date(r.created_at).toISOString().slice(0, 10)}`));

    if (!APPLY) {
      console.log('\nDRY RUN — no changes made. Re-run with --apply to park these cases.');
      return;
    }

    const updated = await pool.query(
      `WITH targets AS (
         SELECT c.id FROM compliance_cases c WHERE ${where}
         ORDER BY c.created_at
         ${LIMIT ? `LIMIT ${Number(LIMIT)}` : ''}
       )
       UPDATE compliance_cases
          SET state = $${params.length + 1}
        WHERE id IN (SELECT id FROM targets)
      RETURNING id`,
      [...params, PARK_STATE]
    );
    console.log(`\nParked ${updated.rowCount} case(s) to ${PARK_STATE}. The recovery worker will now ignore them.`);
  } catch (error) {
    console.error('park-stuck-cases failed:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
