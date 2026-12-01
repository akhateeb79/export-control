'use strict';

const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const test = require('node:test');
const { createPool } = require('../db');
const { createApp } = require('../app');

const PASSWORD = 'Settings-Test-Password-1A';

function uuid() {
  return crypto.randomUUID();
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
  const jar = new Map(String(cookies || '').split(';').map((entry) => entry.trim().split('=').slice(0, 2)).filter(([name, value]) => name && value));
  for (const cookie of setCookies) {
    const [name, value] = cookie.split(';', 1)[0].split('=');
    if (name) jar.set(name, value);
  }
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('json') ? await response.json() : await response.text();
  return { status: response.status, body, cookies: [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ') };
}

test('settings, organisation, credential, session, and notification state persist through the API', async () => {
  const run = uuid();
  const tenantId = uuid();
  const userId = uuid();
  const email = `settings-${run}@example.test`;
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
  const pool = createPool(config);
  const seed = await pool.connect();
  try {
    await seed.query('BEGIN');
    await seed.query(`INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [tenantId, `Settings Test ${run}`]);
    await seed.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    await seed.query(
      `INSERT INTO users (id, tenant_id, email, role, full_name)
       VALUES ($1, $2, $3, 'COMPLIANCE_ADMIN', 'Initial Name')`,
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
    const agent = await seed.query(`SELECT id FROM agent_versions ORDER BY published_at DESC NULLS LAST LIMIT 1`);
    assert.ok(agent.rows[0], 'test database needs a seeded agent version');
    const findingId = uuid();
    await seed.query(
      `INSERT INTO icp_audit_agent_findings
       (id, tenant_id, finding_type, severity, affected_count, recommendation, detail, agent_version_id)
       VALUES ($1, $2, 'CECO_REVIEW_BACKLOG', 'HIGH', 1, 'Review the queue', 'Settings route test finding', $3)`,
      [findingId, tenantId, agent.rows[0].id]
    );
    await seed.query('COMMIT');
    seed.release();

    const app = createApp({ pool, config });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const login = await request(baseUrl, '/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password: PASSWORD }) });
      assert.equal(login.status, 200);

      const profile = await request(baseUrl, '/api/v1/users/me', { cookies: login.cookies });
      assert.equal(profile.status, 200);
      assert.equal(profile.body.user.full_name, 'Initial Name');

      const profileUpdate = await request(baseUrl, '/api/v1/users/me/profile', {
        method: 'PATCH', cookies: login.cookies, body: JSON.stringify({ full_name: 'Updated Name', job_title: 'Export Manager' })
      });
      assert.equal(profileUpdate.status, 200);
      assert.equal(profileUpdate.body.user.job_title, 'Export Manager');

      const preferences = await request(baseUrl, '/api/v1/users/me/notification-preferences', {
        method: 'PATCH', cookies: login.cookies, body: JSON.stringify({ preferences: { AUDIT_FINDING_HIGH: { in_app: true, email: false } } })
      });
      assert.equal(preferences.status, 200);
      assert.equal(preferences.body.preferences.AUDIT_FINDING_HIGH.email, false);

      const organisationUpdate = await request(baseUrl, '/api/v1/tenants/me/organisation', {
        method: 'PATCH', cookies: login.cookies,
        body: JSON.stringify({ company_name: 'Updated Organisation', country_of_incorporation: 'JO', registration_number: 'REG-1', primary_compliance_email: email, bafa_form_reference: 'BAFA-1' })
      });
      assert.equal(organisationUpdate.status, 200);
      assert.equal(organisationUpdate.body.organisation.company_name, 'Updated Organisation');

      const generated = await request(baseUrl, '/api/v1/tenants/me/api-credentials', { method: 'POST', cookies: login.cookies });
      assert.equal(generated.status, 201);
      assert.match(generated.body.api_key, /^ecp_/);
      const credentials = await request(baseUrl, '/api/v1/tenants/me/api-credentials', { cookies: login.cookies });
      assert.equal(credentials.status, 200);
      assert.equal(credentials.body.credentials.length, 1);
      const revoked = await request(baseUrl, `/api/v1/tenants/me/api-credentials/${generated.body.credential.id}`, { method: 'DELETE', cookies: login.cookies });
      assert.equal(revoked.status, 200);

      const notifications = await request(baseUrl, '/api/v1/notifications?unread_only=true', { cookies: login.cookies });
      assert.equal(notifications.status, 200);
      assert.equal(notifications.body.total_unread, 1);
      const readOne = await request(baseUrl, `/api/v1/notifications/${findingId}/read`, { method: 'POST', cookies: login.cookies });
      assert.equal(readOne.status, 200);
      const readAll = await request(baseUrl, '/api/v1/notifications/read-all', { method: 'POST', cookies: login.cookies });
      assert.equal(readAll.status, 200);
      const unread = await request(baseUrl, '/api/v1/notifications?unread_only=true', { cookies: login.cookies });
      assert.equal(unread.body.total_unread, 0);

      const sessions = await request(baseUrl, '/api/v1/users/me/sessions', { cookies: login.cookies });
      assert.equal(sessions.status, 200);
      assert.ok(sessions.body.sessions.some((session) => session.is_current));
      const invalidated = await request(baseUrl, '/api/v1/users/me/sessions/others', { method: 'DELETE', cookies: login.cookies });
      assert.equal(invalidated.status, 200);

      const passwordUpdate = await request(baseUrl, '/api/v1/users/me/password', {
        method: 'PATCH', cookies: login.cookies,
        body: JSON.stringify({ current_password: PASSWORD, new_password: 'Updated-Password-2B', confirm_password: 'Updated-Password-2B' })
      });
      assert.equal(passwordUpdate.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await pool.end();
  }
});