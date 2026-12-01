'use strict';

const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const http = require('node:http');
const test = require('node:test');
const { createPool } = require('../db');
const { createApp } = require('../app');

const PASSWORD = 'Slice16B-Test-Password!';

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
    headers: {
      'content-type': 'application/json',
      ...(fetchOptions.headers || {}),
      ...(cookies ? { cookie: cookies } : {})
    }
  });
  const setCookies = response.headers.getSetCookie?.()
    || (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
  const cookieJar = new Map(
    String(cookies || '').split(';').map((entry) => entry.trim().split('=').slice(0, 2))
      .filter(([name, value]) => name && value)
  );
  for (const setCookie of setCookies) {
    const [name, value] = setCookie.split(';', 1)[0].split('=');
    if (name) cookieJar.set(name, value);
  }
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('json')
    ? await response.json()
    : contentType.includes('application/pdf') ? await response.arrayBuffer() : await response.text();
  return {
    status: response.status,
    body,
    headers: response.headers,
    cookies: [...cookieJar.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
  };
}

test('Slice 16B provides tenant acknowledgement, registry export, and dossier download', async () => {
  const run = uuid();
  const tenantId = uuid();
  const userId = uuid();
  const caseId = uuid();
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const config = {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET || process.env.SESSION_SECRET,
    refreshSecret: `${process.env.JWT_SECRET || process.env.SESSION_SECRET}:refresh`,
    matchingServiceUrl: '',
    listFreshnessHours: 24 * 30,
    requiredListSources: ['OFAC_SDN'],
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1_000,
    accessTokenTtl: '15m',
    refreshTokenTtl: '7d'
  };
  assert.ok(config.jwtSecret);
  const pool = createPool(config);
  const email = `compliance-admin-${run}@example.test`;
  const seed = await pool.connect();
  try {
    await seed.query('BEGIN');
    await seed.query(
      `INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
      [tenantId, `Slice 16B Test ${run}`]
    );
    await seed.query(`SET LOCAL app.tenant_id = '${tenantId}'`);
    await seed.query(
      `INSERT INTO users (id, tenant_id, email, role) VALUES ($1, $2, $3, 'COMPLIANCE_ADMIN')`,
      [userId, tenantId, email]
    );
    await seed.query(
      `INSERT INTO auth_credentials (user_id, tenant_id, email, password_hash, mfa_enabled)
       VALUES ($1, $2, $3, $4, FALSE)`,
      [userId, tenantId, email, passwordHash]
    );
    await seed.query(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status, period_start, period_end)
       VALUES ($1, $2, 'PROFESSIONAL', 'ACTIVE', CURRENT_DATE - 1, CURRENT_DATE + 30)`,
      [uuid(), tenantId]
    );
    await seed.query(
      `INSERT INTO compliance_cases
         (id, tenant_id, case_ref, state, destination_country, stated_end_use, retention_until)
       VALUES ($1, $2, $3, 'DRAFT', 'AE', 'Slice 16B test transaction',
               (CURRENT_DATE + interval '5 years')::date)`,
      [caseId, tenantId, `SLICE16B-${run}`]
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
      body: JSON.stringify({ email, password: PASSWORD })
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.retention_acknowledged, false);

    const session = await request(baseUrl, '/api/v1/auth/session', { cookies: login.cookies });
    assert.equal(session.status, 200);
    assert.equal(session.body.user.retention_acknowledged, false);

    const registry = await request(
      baseUrl,
      `/api/v1/cases?registry=true&q=${encodeURIComponent(`SLICE16B-${run}`)}&page=1&page_size=25`,
      { cookies: login.cookies }
    );
    assert.equal(registry.status, 200);
    assert.equal(registry.body.total_count, 1);
    assert.equal(registry.body.cases[0].case_ref, `SLICE16B-${run}`);

    const csv = await request(baseUrl, '/api/v1/cases/export?registry=true&format=csv', { cookies: login.cookies });
    assert.equal(csv.status, 200);
    assert.match(String(csv.body), /case_ref,status,destination_country/);
    assert.match(String(csv.body), new RegExp(`SLICE16B-${run}`));
    assert.doesNotMatch(String(csv.body), new RegExp(email));

    const dossier = await request(baseUrl, `/api/v1/cases/${caseId}/dossier`, { cookies: login.cookies });
    assert.equal(dossier.status, 200);
    assert.equal(dossier.headers.get('content-type'), 'application/pdf');
    assert.ok(dossier.body.byteLength > 1_000);

    const acknowledgement = await request(baseUrl, '/api/v1/tenants/retention-acknowledge', {
      method: 'POST',
      cookies: login.cookies,
      body: '{}'
    });
    assert.equal(acknowledgement.status, 200);
    assert.equal(acknowledgement.body.user.retention_acknowledged, true);

    const refreshedSession = await request(baseUrl, '/api/v1/auth/session', { cookies: login.cookies });
    assert.equal(refreshedSession.status, 200);
    assert.equal(refreshedSession.body.user.retention_acknowledged, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});