'use strict';
// Soft-archive FAILED cases so they drop out of the registry/operator views
// while preserving the full audit trail (sets archived_at + archived_reason;
// does NOT delete). Primarily used to clear the FAILED test backlog.
//
// Dry-run by default (prints what WOULD change). Pass --apply to execute.
//
// Usage:
//   node --env-file .env scripts/archive-failed-cases.js                 # dry-run
//   node --env-file .env scripts/archive-failed-cases.js --apply         # execute
//   node --env-file .env scripts/archive-failed-cases.js --state REJECTED --apply
//   node --env-file .env scripts/archive-failed-cases.js --tenant <uuid> --apply
//   node --env-file .env scripts/archive-failed-cases.js --reason "..." --apply
//
// Flags:
//   --apply            Perform the update (otherwise dry-run).
//   --state S          State to archive (default FAILED).
//   --tenant <uuid>    Restrict to one tenant.
//   --reason TEXT      Reason recorded on each archived case.
//   --limit N          Cap the number archived in this run (default: no cap).

const { createPool } = require('../api/db');
const { loadConfig } = require('../api/config');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const APPLY = process.argv.includes('--apply');
const STATE = String(arg('--state', 'FAILED')).toUpperCase();
const TENANT = arg('--tenant', null);
const REASON = arg('--reason', 'Test/abandoned case backlog cleanup');
const LIMIT = arg('--limit', null);

(async () => {
  const pool = createPool(loadConfig());
  try {
    const where = `
      c.state = $1
      AND c.archived_at IS NULL
      ${TENANT ? 'AND c.tenant_id = $2::uuid' : ''}
    `;
    const params = [STATE, ...(TENANT ? [TENANT] : [])];

    const summary = await pool.query(
      `SELECT count(*)::int AS n FROM compliance_cases c WHERE ${where}`,
      params
    );
    const total = summary.rows[0].n;

    console.log(`Archiving state=${STATE}${TENANT ? `, tenant ${TENANT}` : ''}, reason="${REASON}".`);
    console.log(`Candidates to archive: ${total}`);

    if (total === 0) { console.log('Nothing to do.'); return; }

    const sample = await pool.query(
      `SELECT c.case_ref, c.created_at FROM compliance_cases c WHERE ${where} ORDER BY c.created_at LIMIT 5`,
      params
    );
    console.log('Sample:');
    sample.rows.forEach((r) => console.log(`  ${r.case_ref}  ${new Date(r.created_at).toISOString().slice(0, 10)}`));

    if (!APPLY) {
      console.log('\nDRY RUN — no changes made. Re-run with --apply to archive these cases.');
      return;
    }

    const reasonIdx = params.length + 1;
    const updated = await pool.query(
      `WITH targets AS (
         SELECT c.id FROM compliance_cases c WHERE ${where}
         ORDER BY c.created_at
         ${LIMIT ? `LIMIT ${Number(LIMIT)}` : ''}
       )
       UPDATE compliance_cases
          SET archived_at = now(), archived_reason = $${reasonIdx}
        WHERE id IN (SELECT id FROM targets)
      RETURNING id`,
      [...params, REASON]
    );
    console.log(`\nArchived ${updated.rowCount} case(s). They are now hidden from the registry.`);
  } catch (error) {
    console.error('archive-failed-cases failed:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
