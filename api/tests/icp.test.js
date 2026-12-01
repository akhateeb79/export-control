'use strict';

const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const http = require('node:http');
const test = require('node:test');
const { createApp } = require('../app');
const { createPool } = require('../db');

const TEST_PASSWORD = 'Icp-Integration-Test-Password!';

function uuid() {
  return crypto.randomUUID();
}

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function request(baseUrl, path, options = {}) {
  const { cookies, ...fetchOptions } = options;
  const response = await fetch(`${baseUrl}${path}`, {
    ...fetchOptions,
    headers: { 'content-type': 'application/json', ...(fetchOptions.headers || {}), ...(cookies ? { cookie: cookies } : {}) }
  });
  const body = response.status === 204 ? null : await response.json();
  const setCookies = response.headers.getSetCookie?.() || [];
  const cookieJar = new Map(String(cookies || '').split(';').map((entry) => entry.trim().split('=').slice(0, 2)).filter(([name, value]) => name && value));
  for (const setCookie of setCookies) {
    const [name, value] = setCookie.split(';', 1)[0].split('=');
    if (name) cookieJar.set(name, value);
  }
  return { status: response.status, body, cookies: [...cookieJar.entries()].map(([name, value]) => `${name}=${value}`).join('; ') };
}

test('ICP programme lifecycle returns health JSON and protects tenant records', async () => {
  const run = uuid();
  const tenantId = uuid();
  const adminId = uuid();
  const officerId = uuid();
  const staffId = uuid();
  const config = {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET || process.env.SESSION_SECRET,
    refreshSecret: `${process.env.JWT_SECRET || process.env.SESSION_SECRET}:refresh`,
    matchingServiceUrl: '',
    listFreshnessHours: 720,
    requiredListSources: ['OFAC_SDN'],
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1_000,
    accessTokenTtl: '15m',
    refreshTokenTtl: '7d'
  };
  assert.ok(config.jwtSecret);
  const pool = createPool(config);
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12);
  const email = `icp-admin-${run}@example.test`;
  const officerEmail = `icp-officer-${run}@example.test`;
  const seed = await pool.connect();
  try {
    await seed.query('BEGIN');
    await seed.query(
      `INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
      [tenantId, `ICP Test ${run}`]
    );
    await seed.query(
      `INSERT INTO users (id, tenant_id, email, role, display_name) VALUES
       ($1, $3, $4, 'COMPLIANCE_ADMIN', 'ICP Test CECO'),
       ($2, $3, $5, 'COMPLIANCE_OFFICER', 'ICP Test Officer'),
       ($6, $3, $7, 'EXPORT_CONTROL_OFFICER', 'ICP Staff Member')`,
      [adminId, officerId, tenantId, email, officerEmail, staffId, `icp-staff-${run}@example.test`]
    );
    await seed.query(
      `INSERT INTO auth_credentials (user_id, tenant_id, email, password_hash)
       VALUES ($1, $2, $3, $4), ($5, $2, $6, $4)`,
      [adminId, tenantId, email, passwordHash, officerId, officerEmail]
    );
    await seed.query(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status, period_start, period_end)
       VALUES ($1, $2, 'PROFESSIONAL', 'ACTIVE', CURRENT_DATE - 1, CURRENT_DATE + 30)`,
      [uuid(), tenantId]
    );
    await seed.query('COMMIT');
  } catch (error) {
    await seed.query('ROLLBACK');
    throw error;
  } finally {
    seed.release();
  }

  const app = createApp({ config, pool });
  const server = http.createServer(app);
  const baseUrl = await startServer(server);
  try {
    const login = await request(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: TEST_PASSWORD })
    });
    assert.equal(login.status, 200);
    let cookies = login.cookies;

    const programme = await request(baseUrl, '/api/v1/icp/programme', {
      method: 'PATCH',
      cookies,
      body: JSON.stringify({
        ceco_user_id: adminId,
        appointment_date: '2026-09-11',
        management_commitment_date: '2026-09-11',
        programme_status: 'ACTIVE'
      })
    });
    assert.equal(programme.status, 201);
    assert.equal(programme.body.programme.ceco_user_id, adminId);

    const staff = await request(baseUrl, '/api/v1/icp/staff', {
      method: 'POST',
      cookies,
      body: JSON.stringify({
        user_id: staffId,
        full_name: 'ICP Staff Member',
        role_in_icp: 'EXPORT_CONTROL_OFFICER',
        qualification_verified: true
      })
    });
    assert.equal(staff.status, 201);
    const staffRecordId = staff.body.staff.id;
    assert.equal(staffRecordId.length, 36);

    const deputy = await request(baseUrl, '/api/v1/icp/staff', {
      method: 'POST',
      cookies,
      body: JSON.stringify({
        user_id: officerId,
        full_name: 'ICP Test Officer',
        role_in_icp: 'DEPUTY_CECO'
      })
    });
    assert.equal(deputy.status, 201);

    for (const staffRecord of [staffRecordId, deputy.body.staff.id]) {
      const training = await request(baseUrl, '/api/v1/icp/training', {
        method: 'POST',
        cookies,
        body: JSON.stringify({
          staff_record_id: staffRecord,
          training_type: 'ANNUAL',
          topic: 'Export control programme induction',
          completed_date: '2026-09-11',
          expiry_date: '2027-09-11'
        })
      });
      assert.equal(training.status, 201);
    }

    const document = await request(baseUrl, '/api/v1/icp/documents', {
      method: 'POST',
      cookies,
      body: JSON.stringify({
        document_type: 'PROCESS_MANUAL',
        title: 'ICP Process Manual',
        file_path: 'database:icp-process-manual',
        effective_date: '2026-09-11',
        status: 'CURRENT'
      })
    });
    assert.equal(document.status, 201);

    const risk = await request(baseUrl, '/api/v1/icp/risk-profiles', {
      method: 'POST',
      cookies,
      body: JSON.stringify({
        business_activity_type: 'Technology re-export',
        product_range_risk: 'HIGH',
        customer_geography_risk: 'MEDIUM',
        regulatory_exposure_score: 70,
        approved_by_ceco: true
      })
    });
    assert.equal(risk.status, 201);

    const audit = await request(baseUrl, '/api/v1/icp/audits', {
      method: 'POST',
      cookies,
      body: JSON.stringify({
        audit_type: 'PROCESS_RELATED',
        conducted_by_name: 'ICP Test CECO',
        conducted_date: '2026-09-11',
        next_audit_due: '2027-09-11',
        overall_result: 'SATISFACTORY',
        criteria_scores: { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 80, 7: 100, 8: 100, 9: 60 }
      })
    });
    assert.equal(audit.status, 201);

    const health = await request(baseUrl, '/api/v1/icp/health', { cookies });
    assert.equal(health.status, 200);
    assert.deepEqual(Object.keys(health.body.criteria), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.equal(health.body.criteria['9'].score, 60);
    assert.equal(health.body.criteria['9'].label, 'Physical security');
    assert.equal(typeof health.body.overall_health, 'number');
    assert.equal(health.body.programme_status, 'ACTIVE');
    assert.equal(health.body.ceco_name, 'ICP Test CECO');
    assert.ok(Array.isArray(health.body.expiring_training));

    const anonymousReport = await request(baseUrl, '/api/v1/icp/whistleblower', {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, category: 'PROCEDURE_VIOLATION', description: 'Test anonymous report' })
    });
    assert.equal(anonymousReport.status, 201);
    assert.equal(anonymousReport.body.report.is_anonymous, true);

    const reports = await request(baseUrl, '/api/v1/icp/whistleblower', { cookies });
    assert.equal(reports.status, 200);
    assert.equal(reports.body.reports.length >= 1, true);

    const tenantClient = await pool.connect();
    try {
      await tenantClient.query('BEGIN');
      await tenantClient.query(`SET LOCAL app.tenant_id = '${tenantId}'`);
      const isolated = await tenantClient.query(`SELECT count(*)::int AS count FROM icp_programme WHERE tenant_id = $1`, [tenantId]);
      assert.equal(isolated.rows[0].count, 1);
      await tenantClient.query('COMMIT');
    } finally {
      tenantClient.release();
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});