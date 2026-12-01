'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createProtectedMiddleware } = require('../middleware');
const { createUserManagement } = require('../../src/admin/user-management');

test('platform authorization requires a tenantless SUPER_ADMIN', () => {
  const middleware = createProtectedMiddleware({
    pool: {},
    config: { rateLimitWindowMs: 60_000, rateLimitMax: 100 }
  });
  let tenantBoundError;
  middleware.requirePlatformAdmin(
    { auth: { role: 'SUPER_ADMIN', tenant_id: '10000000-0000-4000-8000-000000000001' } },
    {},
    (error) => { tenantBoundError = error; }
  );
  assert.equal(tenantBoundError?.status, 403);

  let platformError;
  middleware.requirePlatformAdmin(
    { auth: { role: 'SUPER_ADMIN', tenant_id: null } },
    {},
    (error) => { platformError = error; }
  );
  assert.equal(platformError, undefined);
});

test('tenant user management cannot assign SUPER_ADMIN', async () => {
  const users = createUserManagement({ auditWriter: async () => {} });
  await assert.rejects(
    users.createUser({}, {
      tenantId: '10000000-0000-4000-8000-000000000001',
      actor: { role: 'CLIENT_ADMIN', user_id: '20000000-0000-4000-8000-000000000001' },
      email: 'escalation@example.test',
      role: 'SUPER_ADMIN'
    }),
    (error) => error.status === 400 && error.code === 'VALIDATION_FAILED'
  );
});