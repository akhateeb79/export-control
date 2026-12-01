'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { createPool } = require('../db');
const { runAuditMonitor } = require('../../src/services/auditMonitor');

function uuid() {
  return crypto.randomUUID();
}

test('AUDIT monitor sends aggregate-only data, stores findings, notifies roles, and writes one run audit', async () => {
  const run = uuid();
  const tenantId = uuid();
  const userId = uuid();
  const caseId = uuid();
  const partyId = uuid();
  const config = {
    databaseUrl: process.env.DATABASE_URL,
    anthropicApiKey: null
  };
  const pool = createPool(config);
  const seed = await pool.connect();
  try {
    await seed.query('BEGIN');
    await seed.query(
      `INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
      [tenantId, `Audit Monitor ${run}`]
    );
    await seed.query(
      `INSERT INTO users (id, tenant_id, email, role, display_name)
       VALUES ($1, $2, $3, 'COMPLIANCE_OFFICER', 'Audit Officer')`,
      [userId, tenantId, `audit-officer-${run}@example.test`]
    );
    await seed.query(
      `INSERT INTO parties (id, tenant_id, legal_name, name_script, country_code)
       VALUES ($1, $2, 'Sensitive Party Name', 'LATIN', 'AE')`,
      [partyId, tenantId]
    );
    await seed.query(
      `INSERT INTO compliance_cases (
         id, tenant_id, case_ref, state, destination_country, stated_end_use,
         created_at, retention_until
       ) VALUES ($1, $2, $3, 'AWAITING_CECO_REVIEW', 'AE', 'Industrial use',
                 now() - interval '80 hours', CURRENT_DATE + 365)`,
      [caseId, tenantId, `AUD-${run}`]
    );
    await seed.query(
      `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
       VALUES ($1, $2, $3, $4, 'INITIATOR')`,
      [uuid(), tenantId, caseId, partyId]
    );
    const listVersion = await seed.query(
      `SELECT id, source_code FROM list_versions
        WHERE status = 'ACTIVE'
        ORDER BY fetched_at DESC
        LIMIT 1`
    );
    assert.ok(listVersion.rows[0], 'development database needs an active sanctions list version');
    await seed.query(
      `INSERT INTO screening_results (
         id, tenant_id, case_id, party_id, source_code, list_version_id,
         status, top_score
       ) VALUES ($1, $2, $3, $4, $5, $6, 'POSSIBLE_HIT', 91)`,
      [uuid(), tenantId, caseId, partyId, listVersion.rows[0].source_code, listVersion.rows[0].id]
    );
    await seed.query('COMMIT');
  } catch (error) {
    await seed.query('ROLLBACK');
    throw error;
  } finally {
    seed.release();
  }

  let modelInput;
  const notifications = [];
  try {
    const result = await runAuditMonitor(tenantId, pool, {
      config,
      modelClient: async ({ agent, input }) => {
        assert.equal(agent.agent_code, 'AUDIT');
        assert.equal(agent.version_label, 'v1');
        modelInput = input;
        const rawInput = JSON.stringify(input);
        assert.doesNotMatch(rawInput, /Sensitive Party Name/);
        assert.doesNotMatch(rawInput, /Industrial use/);
        return [{
          finding_type: 'STUCK_CASES',
          severity: 'HIGH',
          affected_count: 1,
          affected_case_refs: [`AUD-${run}`],
          recommendation: 'Compliance Officer should review the case within 24 hours and document the disposition.',
          detail: 'The case has remained in AWAITING_CECO_REVIEW beyond the configured threshold.'
        }];
      },
      notification: {
        async notifyAuditFinding(client, payload) {
          notifications.push(payload);
          assert.equal(payload.finding.severity, 'HIGH');
          assert.equal(payload.finding.affected_case_refs[0], `AUD-${run}`);
          assert.ok(client);
        }
      }
    });

    assert.equal(result.findingCount, 1);
    assert.equal(result.agentVersionId, '00000000-0000-0000-0000-000000000606');
    assert.equal(modelInput.stuck_cases[0].case_ref, `AUD-${run}`);
    assert.equal(notifications.length, 1);

    const finding = await pool.query(
      `SELECT finding_type, severity, affected_count, affected_case_refs,
              agent_version_id, resolved_at
         FROM icp_audit_agent_findings
        WHERE tenant_id = $1`,
      [tenantId]
    );
    assert.equal(finding.rows.length, 1);
    assert.equal(finding.rows[0].finding_type, 'STUCK_CASES');
    assert.equal(finding.rows[0].severity, 'HIGH');
    assert.deepEqual(finding.rows[0].affected_case_refs, [`AUD-${run}`]);
    assert.equal(finding.rows[0].agent_version_id, '00000000-0000-0000-0000-000000000606');
    assert.equal(finding.rows[0].resolved_at, null);

    const audit = await pool.query(
      `SELECT event_type, actor_type, agent_version_id, after_state, rationale
         FROM audit_events
        WHERE tenant_id = $1 AND event_type = 'AUDIT_MONITOR_RUN'`,
      [tenantId]
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_type, 'AGENT');
    assert.equal(audit.rows[0].agent_version_id, '00000000-0000-0000-0000-000000000606');
    assert.equal(audit.rows[0].after_state.finding_count, 1);
    assert.match(audit.rows[0].rationale, /aggregated data only/);
  } finally {
    await pool.end();
  }
});