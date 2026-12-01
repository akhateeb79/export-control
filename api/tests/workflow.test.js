'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { beginTenantTransaction, createPool } = require('../db');
const { writeAudit } = require('../audit');
const {
  createCaseLifecycle
} = require('../../src/workflow/case-lifecycle');

function uuid() {
  return crypto.randomUUID();
}

function transitionClient({
  state = 'PENDING_REVIEW',
  confirmed = false,
  screened = false,
  classified = false,
  events = []
}) {
  const calls = [];
  return {
    calls,
    query: async (sql) => {
      calls.push(sql);
      if (sql.includes('SELECT id, tenant_id, state, fired_rule_code')) {
        return {
          rows: [{
            id: 'case-1',
            tenant_id: 'tenant-1',
            state,
            fired_rule_code: null
          }]
        };
      }
      if (sql.includes("status = 'CONFIRMED_HIT'")) {
        return { rows: [{ blocked: confirmed }] };
      }
      if (sql.includes('FROM screening_results') && sql.includes('AS recorded')) {
        return { rows: [{ recorded: screened }] };
      }
      if (sql.includes('FROM case_products') && sql.includes('AS recorded')) {
        return { rows: [{ recorded: classified }] };
      }
      if (sql.trimStart().startsWith('UPDATE compliance_cases')) {
        events.push('update');
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    }
  };
}

function lifecycleFor(client, events, auditWriter = async () => {
  events.push('audit');
}) {
  return createCaseLifecycle({
    auditWriter,
    notificationService: {
      notifyTransition: async () => {
        events.push('notification');
        return [];
      }
    }
  });
}

test('a case cannot reach APPROVED without screening and classification records', async () => {
  for (const fixture of [
    { screened: false, classified: false },
    { screened: true, classified: false },
    { screened: false, classified: true }
  ]) {
    const events = [];
    const client = transitionClient(fixture);
    const lifecycle = lifecycleFor(client, events);
    await assert.rejects(
      lifecycle.transition(client, {
        tenantId: 'tenant-1',
        caseId: 'case-1',
        toState: 'APPROVED',
        actor: { id: uuid(), role: 'COMPLIANCE_OFFICER' }
      }),
      (error) => error.code === 'IMMUTABLE_RULE'
        && error.details.rule === 'APPROVAL_REQUIRES_SCREENING_AND_CLASSIFICATION'
    );
    assert.deepEqual(events, []);
    assert.equal(client.calls.some((sql) => sql.startsWith('UPDATE compliance_cases')), false);
  }

  const events = [];
  const client = transitionClient({ screened: true, classified: true, events });
  const lifecycle = lifecycleFor(client, events);
  const result = await lifecycle.transition(client, {
    tenantId: 'tenant-1',
    caseId: 'case-1',
    toState: 'APPROVED',
    actor: { id: uuid(), role: 'COMPLIANCE_OFFICER' }
  });
  assert.equal(result.state, 'APPROVED');
  assert.deepEqual(events, ['audit', 'update', 'notification']);
});

test('a confirmed sanctions match permanently blocks every role from overriding it', async () => {
  for (const role of ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'CLIENT_ADMIN', 'SUPER_ADMIN']) {
    const events = [];
    const client = transitionClient({ confirmed: true });
    const lifecycle = lifecycleFor(client, events);
    await assert.rejects(
      lifecycle.transition(client, {
        tenantId: 'tenant-1',
        caseId: 'case-1',
        toState: 'APPROVED',
        actor: { id: uuid(), role }
      }),
      (error) => error.code === 'IMMUTABLE_RULE'
        && error.details.rule === 'CONFIRMED_SANCTIONS_MATCH'
    );
    assert.deepEqual(events, []);
    assert.equal(client.calls.some((sql) => sql.startsWith('UPDATE compliance_cases')), false);
  }
});

test('state transition audit is written before the state update completes', async () => {
  const events = [];
  const client = transitionClient({ screened: true, classified: true, events });
  const lifecycle = lifecycleFor(client, events);
  await lifecycle.transition(client, {
    tenantId: 'tenant-1',
    caseId: 'case-1',
    toState: 'APPROVED',
    actor: { id: uuid(), role: 'COMPLIANCE_OFFICER' },
    rationale: 'Records are complete.'
  });
  assert.deepEqual(events, ['audit', 'update', 'notification']);
});

test('a transition fails without updating state when the audit write fails', async () => {
  const events = [];
  const client = transitionClient({ screened: true, classified: true });
  const lifecycle = lifecycleFor(client, events, async () => {
    events.push('audit');
    throw new Error('audit unavailable');
  });
  await assert.rejects(
    lifecycle.transition(client, {
      tenantId: 'tenant-1',
      caseId: 'case-1',
      toState: 'APPROVED',
      actor: { id: uuid(), role: 'COMPLIANCE_OFFICER' }
    }),
    /audit unavailable/
  );
  assert.deepEqual(events, ['audit']);
  assert.equal(client.calls.some((sql) => sql.startsWith('UPDATE compliance_cases')), false);
});

test('audit rows reject update and delete operations', async () => {
  const config = require('../config').loadConfig();
  const pool = createPool(config);
  const tenantId = uuid();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
      tenantId,
      `Workflow audit test ${tenantId}`
    ]);
    await beginTenantTransaction(client, tenantId);
    await writeAudit(client, {
      tenantId,
      eventType: 'WORKFLOW_APPEND_ONLY_TEST',
      actorType: 'SYSTEM',
      afterState: { state: 'PENDING_REVIEW' }
    });
    await client.query('COMMIT');
  } finally {
    client.release();
  }

  const recorded = await pool.query(
    `SELECT id FROM audit_events WHERE tenant_id = $1 ORDER BY sequence_no DESC LIMIT 1`,
    [tenantId]
  );
  assert.ok(recorded.rows[0]);

  const updateClient = await pool.connect();
  try {
    await updateClient.query('BEGIN');
    await updateClient.query(`SET LOCAL app.tenant_id = '${tenantId}'`);
    await assert.rejects(
      updateClient.query(
        `UPDATE audit_events SET rationale = 'tampered' WHERE tenant_id = $1 AND id = $2`,
        [tenantId, recorded.rows[0].id]
      ),
      /append-only/
    );
    await updateClient.query('ROLLBACK');
  } finally {
    updateClient.release();
  }

  const deleteClient = await pool.connect();
  try {
    await deleteClient.query('BEGIN');
    await deleteClient.query(`SET LOCAL app.tenant_id = '${tenantId}'`);
    await assert.rejects(
      deleteClient.query(
        `DELETE FROM audit_events WHERE tenant_id = $1 AND id = $2`,
        [tenantId, recorded.rows[0].id]
      ),
      /append-only/
    );
    await deleteClient.query('ROLLBACK');
  } finally {
    deleteClient.release();
    await pool.end();
  }
});