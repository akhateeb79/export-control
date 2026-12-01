'use strict';
// Trigger a single clean orchestration run for a case that is parked at SCREENING.
const { loadConfig } = require('../api/config');
const { createPool } = require('../api/db');
const { createClassificationService } = require('../api/classification');
const { createLicenceDeterminationAgent } = require('../src/agents/licence-determination-agent');
const { createNotificationService } = require('../src/services/notification');
const { orchestrate } = require('../api/orchestrator');

const caseId = process.argv[2];
const tenantId = process.argv[3] || '10000000-0000-4000-8000-000000000001';
if (!caseId) { console.error('usage: node trigger-orchestration.js <caseId> [tenantId]'); process.exit(1); }

(async () => {
  const config = loadConfig();
  const pool = createPool(config);
  const classifier = createClassificationService({ pool, config });
  const licence = createLicenceDeterminationAgent({ config });
  const notification = createNotificationService();

  console.log(`Orchestrating ${caseId} ... (server worker processes classification jobs)`);
  try {
    const result = await orchestrate(caseId, tenantId, pool, { config, classifier, licence, notification });
    console.log('ORCHESTRATION RESULT:', JSON.stringify(result));
  } catch (e) {
    console.error('ORCHESTRATION ERROR:', e.code || '', e.message);
  }
  // give worker a moment to flush, then report final state
  await new Promise((r) => setTimeout(r, 2000));
  const c = await pool.query('SELECT state, overall_risk, ceco_review_required, unified_recommendation FROM compliance_cases WHERE id=$1', [caseId]);
  console.log('FINAL CASE:', JSON.stringify(c.rows[0]));
  await pool.end();
  process.exit(0);
})();
