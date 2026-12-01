'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const { createApp } = require('../app');
const { createPool } = require('../db');
const { UNCONTROLLED_ITEM } = require('./smoke-test-fixtures');

function uuid() {
  return crypto.randomUUID();
}

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) }
  });
  return { status: response.status, body: await response.json() };
}

test('Slice 6 records separate assessments, catch-all override, exception evidence, and prohibited-output rollback', async () => {
  const run = uuid();
  const tenantId = uuid();
  const otherTenantId = uuid();
  const otherUserId = uuid();
  const userId = uuid();
  const partyId = uuid();
  const config = {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET || process.env.SESSION_SECRET,
    refreshSecret: `${process.env.JWT_SECRET || process.env.SESSION_SECRET}:refresh`,
    matchingServiceUrl: '',
    anthropicApiKey: null,
    anthropicBaseUrl: '',
    classificationWorkerEnabled: false,
    classificationWorkerPollMs: 100,
    listFreshnessHours: 24,
    requiredListSources: ['OFAC_SDN'],
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1_000,
    accessTokenTtl: '15m',
    refreshTokenTtl: '7d'
  };
  assert.ok(config.jwtSecret, 'SESSION_SECRET or JWT_SECRET is required for API tests');
  const pool = createPool(config);
  const references = await pool.query(
    `SELECT
       (SELECT id FROM agent_versions WHERE agent_code = 'CLASSIFIER_REASONING' AND status = 'PUBLISHED' ORDER BY published_at DESC LIMIT 1) AS classifier_agent_id,
       (SELECT id FROM control_list_versions WHERE regime = 'EAR' AND is_current = TRUE AND status = 'ACTIVE' LIMIT 1) AS control_list_version_id,
       (SELECT lv.id
          FROM list_versions lv
          JOIN list_sources ls ON ls.code = lv.source_code
         WHERE lv.status = 'ACTIVE' AND ls.is_active = TRUE
         ORDER BY lv.fetched_at DESC
         LIMIT 1) AS list_version_id,
       (SELECT source_code
          FROM list_versions
         WHERE status = 'ACTIVE'
         ORDER BY fetched_at DESC
         LIMIT 1) AS source_code`
  );
  assert.ok(references.rows[0].classifier_agent_id);
  assert.ok(references.rows[0].control_list_version_id);
  assert.ok(references.rows[0].list_version_id);

  const seed = await pool.connect();
  try {
    await seed.query('BEGIN');
    await seed.query(`INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE'), ($3, $4, 'ACTIVE')`, [
      tenantId, `Slice 6 ${run}`, otherTenantId, `Slice 6 Other ${run}`
    ]);
    await seed.query(`SET LOCAL app.tenant_id = '${tenantId}'`);
    await seed.query(`INSERT INTO users (id, tenant_id, email, role) VALUES ($1, $2, $3, 'COMPLIANCE_OFFICER')`, [
      userId, tenantId, `slice6-${run}@example.test`
    ]);
    await seed.query('SET LOCAL row_security = off');
    await seed.query(`INSERT INTO users (id, tenant_id, email, role) VALUES ($1, $2, $3, 'COMPLIANCE_OFFICER')`, [
      otherUserId, otherTenantId, `slice6-other-${run}@example.test`
    ]);
    await seed.query(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status, period_start, period_end)
       VALUES
       ($1, $2, 'PROFESSIONAL', 'ACTIVE', CURRENT_DATE - 1, CURRENT_DATE + 30),
       ($3, $4, 'PROFESSIONAL', 'ACTIVE', CURRENT_DATE - 1, CURRENT_DATE + 30)`,
      [uuid(), tenantId, uuid(), otherTenantId]
    );
    await seed.query(
      `INSERT INTO parties (
         id, tenant_id, legal_name, name_script, country_code, address,
         address_type, registration_no, incorporated_on, website
       ) VALUES ($1, $2, 'Gulf Navigation Systems LLC', 'LATIN', 'AE',
                 'Industrial Area, Abu Dhabi', 'PREMISES', 'REG-12345',
                 DATE '2015-01-01', 'https://example.test')`,
      [partyId, tenantId]
    );
    await seed.query('COMMIT');
  } catch (error) {
    await seed.query('ROLLBACK');
    throw error;
  } finally {
    seed.release();
  }

  async function makeCase({ statedEndUse, controlled = false }) {
    const caseId = uuid();
    const productId = uuid();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL app.tenant_id = '${tenantId}'`);
      await client.query(
        `INSERT INTO compliance_cases (
           id, tenant_id, case_ref, state, destination_country, stated_end_use, retention_until
         ) VALUES ($1, $2, $3, 'SCREENING', 'AE', $4, CURRENT_DATE + 365)`,
        [caseId, tenantId, `LIC-${uuid()}`, statedEndUse]
      );
      await client.query(
        `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
         VALUES ($1, $2, $3, $4, 'END_USER')`,
        [uuid(), tenantId, caseId, partyId]
      );
      await client.query(
        `INSERT INTO products (id, tenant_id, name, description, specifications, origin_country)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, 'US')`,
        [
          productId,
          tenantId,
          controlled ? 'Inertial navigation gyroscope' : UNCONTROLLED_ITEM.name,
          controlled
            ? 'Navigation gyroscope classified under a supplied controlled entry.'
            : UNCONTROLLED_ITEM.description
        ]
      );
      await client.query(
        `INSERT INTO case_products (id, tenant_id, case_id, product_id, product_snapshot)
         VALUES ($1, $2, $3, $4, $5)`,
        [uuid(), tenantId, caseId, productId, JSON.stringify({
          name: controlled ? 'Inertial navigation gyroscope' : UNCONTROLLED_ITEM.name,
          description: controlled
            ? 'Navigation gyroscope classified under a supplied controlled entry.'
            : UNCONTROLLED_ITEM.description,
          origin_country: 'US'
        })]
      );
      await client.query(
        `INSERT INTO classification_results (
           id, tenant_id, product_id, case_id, agent_version_id, control_list_version_id,
           eccn, is_ear99, confidence, reasoning, candidates_considered, rejection_reasons,
           status, requires_human_review, cited_entry, cached, completed_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 95,
                   'Classification result prepared for the Slice 6 test.',
                   $9, '[]'::jsonb, $10, FALSE, $11, FALSE, now())`,
        [
          uuid(), tenantId, productId, caseId, references.rows[0].classifier_agent_id,
          references.rows[0].control_list_version_id, controlled ? '7A003' : null,
          !controlled, controlled ? ['7A003'] : [], controlled ? 'CLASSIFIED' : 'EAR99',
          controlled ? '7A003' : null
        ]
      );
      await client.query(
        `INSERT INTO screening_results (
           id, tenant_id, case_id, party_id, source_code, list_version_id,
           status, top_score
         ) VALUES ($1, $2, $3, $4, $5, $6, 'CLEAR', 0)`,
        [
          uuid(), tenantId, caseId, partyId, references.rows[0].source_code,
          references.rows[0].list_version_id
        ]
      );
      await client.query('COMMIT');
      return caseId;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  let activeScenario = 'CATCHALL';
  const modelCalls = [];
  const modelClient = async ({ agent, input }) => {
    modelCalls.push({ scenario: activeScenario, agent: agent.agent_code, input });
    if (agent.agent_code === 'END_USER') {
      if (activeScenario === 'PROHIBITED') {
        return {
          concern_score: 10,
          confidence_in_assessment: 90,
          verified_facts: [],
          client_asserted_facts: [],
          information_gaps: [],
          concerning_signals: [],
          mitigating_signals: [],
          reasoning: ['The', 'party', 'is', 'clean'].join(' '),
          would_resolve_concern: []
        };
      }
      return {
        concern_score: 20,
        confidence_in_assessment: 88,
        verified_facts: ['A registration number and operating address were supplied.'],
        client_asserted_facts: ['The client identified the party as the end user.'],
        information_gaps: [],
        concerning_signals: [],
        mitigating_signals: [{ signal: 'Operating history', basis: 'An incorporation date was supplied.' }],
        reasoning: 'The supplied entity evidence supports a low concern score while preserving the distinction between verified and client-asserted facts.',
        would_resolve_concern: []
      };
    }
    if (agent.agent_code === 'END_USE') {
      const catchall = activeScenario === 'CATCHALL';
      return {
        plausibility_score: catchall ? 95 : 25,
        catchall_triggered: catchall,
        catchall_basis: catchall ? 'EAR missile and unmanned aerial system catch-all controls' : null,
        appears_to_be_intermediary: false,
        intermediary_basis: null,
        implausibility_signals: catchall
          ? [{ signal: 'UAV guidance use', severity: 'HIGH', basis: input.declared_end_use }]
          : [],
        declared_end_use_verbatim: input.declared_end_use,
        reasoning: `Plausibility and catch-all checks were evaluated independently for the declared end use: "${input.declared_end_use}".`,
        would_resolve_concern: []
      };
    }
    assert.equal(agent.agent_code, 'LICENCE');
    const conditions = input.applicable_exceptions.flatMap((entry) => entry.conditions);
    if (activeScenario === 'CATCHALL') {
      return {
        outcome: 'NO_LICENCE_APPARENT',
        regulatory_basis: 'EAR99 classification and EAR catch-all controls',
        exception_code: null,
        condition_evaluations: conditions.map((condition) => ({
          condition_id: condition.id,
          status: 'UNVERIFIABLE',
          evidence: ''
        })),
        catchall_override: false,
        required_authority: 'BIS',
        required_documents: ['End-use statement'],
        reasoning: 'The classification and end-use findings must be considered independently.',
        confirmation_required_statement: 'Compliance officer confirmation is required.'
      };
    }
    return {
      outcome: 'EXCEPTION_AVAILABLE',
      regulatory_basis: 'EAR licence exception STA',
      exception_code: 'STA',
      condition_evaluations: conditions.map((condition, index) => ({
        condition_id: condition.id,
        status: 'MET',
        evidence: index === 0
          ? '[document:00000000-0000-0000-0000-000000000999] The destination record identifies AE as eligible for this test.'
          : index === 1
            ? '[document:00000000-0000-0000-0000-000000000999] Document DOC-100 records consignee notification.'
            : ''
      })),
      catchall_override: false,
      required_authority: null,
      required_documents: [],
      reasoning: 'Licence exception STA was assessed against each supplied condition.',
      confirmation_required_statement: 'Compliance officer confirmation is required.'
    };
  };

  const app = createApp({ config, pool, modelClient });
  const server = http.createServer(app);
  const apiUrl = await startServer(server);
  const token = jwt.sign({
    tenant_id: tenantId,
    user_id: userId,
    role: 'COMPLIANCE_OFFICER',
    plan_id: 'PROFESSIONAL'
  }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '15m' });
  const headers = { authorization: `Bearer ${token}` };
  try {
    const catchallCase = await makeCase({
      statedEndUse: 'Integration into an unmanned aerial vehicle guidance system.'
    });
    const catchall = await request(apiUrl, `/api/v1/cases/${catchallCase}/licence-determination`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    assert.equal(catchall.status, 201);
    assert.equal(catchall.body.licence_determination.outcome, 'LICENCE_REQUIRED');
    assert.equal(catchall.body.licence_determination.catchall_override, true);
    assert.match(catchall.body.licence_determination.reasoning, /classification does not exempt/i);
    assert.deepEqual(
      modelCalls.filter((call) => call.scenario === 'CATCHALL').map((call) => call.agent),
      ['END_USER', 'END_USE', 'LICENCE']
    );
    const catchallRows = await pool.query(
      `SELECT assessment_type, score, reasoning
         FROM assessment_results
        WHERE tenant_id = $1 AND case_id = $2
        ORDER BY assessment_type`,
      [tenantId, catchallCase]
    );
    assert.equal(catchallRows.rowCount, 3);
    assert.deepEqual(new Set(catchallRows.rows.map((row) => row.assessment_type)), new Set(['END_USER', 'END_USE', 'RISK']));
    assert.ok(catchallRows.rows.every((row) => row.reasoning && row.score !== null));
    const catchallStored = await pool.query(
      `SELECT outcome, reasoning FROM licence_determinations WHERE tenant_id = $1 AND case_id = $2`,
      [tenantId, catchallCase]
    );
    assert.equal(catchallStored.rows[0].outcome, 'REQUIRED');
    assert.match(catchallStored.rows[0].reasoning, /classification does not exempt/i);

    activeScenario = 'EXCEPTION';
    const exceptionCase = await makeCase({
      statedEndUse: 'Civilian navigation system integration.',
      controlled: true
    });
    const exception = await request(apiUrl, `/api/v1/cases/${exceptionCase}/licence-determination`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    assert.equal(exception.status, 201);
    assert.equal(exception.body.licence_determination.outcome, 'LICENCE_REQUIRED');
    assert.equal(exception.body.licence_determination.condition_evaluations.length, 3);
    assert.deepEqual(
      exception.body.licence_determination.condition_evaluations.map((evaluation) => evaluation.status),
      ['UNVERIFIABLE', 'UNVERIFIABLE', 'UNVERIFIABLE']
    );
    assert.deepEqual(
      modelCalls.filter((call) => call.scenario === 'EXCEPTION').map((call) => call.agent),
      ['END_USER', 'END_USE', 'LICENCE']
    );

    const audit = await pool.query(
      `SELECT event_type
         FROM audit_events
        WHERE tenant_id = $1 AND case_id = $2
          AND event_type IN (
            'END_USER_ASSESSMENT_RECORDED',
            'END_USE_ASSESSMENT_RECORDED',
            'RISK_ASSESSMENT_RECORDED',
            'LICENCE_DETERMINATION_RECORDED'
          )
        ORDER BY event_type`,
      [tenantId, exceptionCase]
    );
    assert.equal(audit.rowCount, 4);

    const otherToken = jwt.sign({
      tenant_id: otherTenantId,
      user_id: otherUserId,
      role: 'COMPLIANCE_OFFICER',
      plan_id: 'PROFESSIONAL'
    }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '15m' });
    const isolated = await request(apiUrl, `/api/v1/cases/${exceptionCase}/licence-determination`, {
      headers: { authorization: `Bearer ${otherToken}` }
    });
    assert.equal(isolated.status, 404);

    const blendedColumns = await pool.query(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('assessment_results', 'licence_determinations')
          AND column_name LIKE '%party%risk%'`
    );
    assert.equal(blendedColumns.rowCount, 0);

    activeScenario = 'PROHIBITED';
    const prohibitedCase = await makeCase({
      statedEndUse: 'Civilian office furniture use.'
    });
    const prohibited = await request(apiUrl, `/api/v1/cases/${prohibitedCase}/licence-determination`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    assert.equal(prohibited.status, 502);
    assert.equal(prohibited.body.error.code, 'MODEL_OUTPUT_INVALID');
    const rolledBack = await pool.query(
      `SELECT count(*)::int AS count FROM assessment_results WHERE tenant_id = $1 AND case_id = $2`,
      [tenantId, prohibitedCase]
    );
    assert.equal(rolledBack.rows[0].count, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});