'use strict';

const crypto = require('node:crypto');
const { writeAudit } = require('../../api/audit');
const { ApiError } = require('../../api/errors');

const ADMIN_ROLES = new Set(['CLIENT_ADMIN', 'SUPER_ADMIN']);
const USER_ROLES = new Set([
  'INITIATOR',
  'REVIEWER',
  'COMPLIANCE_OFFICER',
  'COMPLIANCE_ADMIN',
  'CLIENT_ADMIN',
  'API_CLIENT'
]);

function assertAdmin(actor) {
  if (!actor || !ADMIN_ROLES.has(actor.role)) {
    throw new ApiError(403, 'PERMISSION_DENIED');
  }
}

function assertRole(role) {
  if (!USER_ROLES.has(role)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['role'] });
}

async function loadUser(client, tenantId, userId, lock = false) {
  const result = await client.query(
    `SELECT id, tenant_id, email, role, status, created_at, updated_at
       FROM users
      WHERE tenant_id = $1 AND id = $2
      ${lock ? 'FOR UPDATE' : ''}`,
    [tenantId, userId]
  );
  if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
  return result.rows[0];
}

function createUserManagement({ auditWriter = writeAudit } = {}) {
  async function listUsers(client, { tenantId, actor, limit = 100, offset = 0 }) {
    assertAdmin(actor);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 100));
    const safeOffset = Math.max(0, Number(offset) || 0);
    const result = await client.query(
      `SELECT u.id, u.email, u.role, u.created_at, u.updated_at,
              u.status,
              (ac.user_id IS NOT NULL) AS credentials_active
         FROM users u
         LEFT JOIN auth_credentials ac
           ON ac.user_id = u.id AND ac.tenant_id = u.tenant_id
        WHERE u.tenant_id = $1
        ORDER BY u.created_at, u.id
        LIMIT $2 OFFSET $3`,
      [tenantId, safeLimit, safeOffset]
    );
    return result.rows;
  }

  async function createUser(client, {
    tenantId, actor, email, role, userId = crypto.randomUUID()
  }) {
    assertAdmin(actor);
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['email'] });
    }
    assertRole(role);
    await auditWriter(client, {
      tenantId,
      eventType: 'ADMIN_USER_CREATED',
      actorType: 'USER',
      actorId: actor.id || actor.user_id,
      afterState: { user_id: userId, email: normalizedEmail, role }
    });
    const result = await client.query(
      `INSERT INTO users (id, tenant_id, email, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, tenant_id, email, role, status, created_at, updated_at`,
      [userId, tenantId, normalizedEmail, role]
    );
    return result.rows[0];
  }

  async function updateUser(client, {
    tenantId, actor, userId, email, role, status
  }) {
    assertAdmin(actor);
    if (email === undefined && role === undefined && status === undefined) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['email', 'role', 'status'] });
    }
    const before = await loadUser(client, tenantId, userId, true);
    const nextEmail = email === undefined ? before.email : String(email).trim().toLowerCase();
    const nextRole = role === undefined ? before.role : role;
    const nextStatus = status === undefined ? (before.status || 'ACTIVE') : String(status).toUpperCase();
    if (!nextEmail || !nextEmail.includes('@')) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['email'] });
    }
    assertRole(nextRole);
    if (!['ACTIVE', 'INACTIVE'].includes(nextStatus)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['status'] });
    }
    await auditWriter(client, {
      tenantId,
      eventType: 'ADMIN_USER_UPDATED',
      actorType: 'USER',
      actorId: actor.id || actor.user_id,
      beforeState: { user_id: userId, email: before.email, role: before.role, status: before.status },
      afterState: { user_id: userId, email: nextEmail, role: nextRole, status: nextStatus }
    });
    const result = await client.query(
      `UPDATE users
          SET email = $3, role = $4, status = $5, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, tenant_id, email, role, status, created_at, updated_at`,
      [tenantId, userId, nextEmail, nextRole, nextStatus]
    );
    await client.query(
      `UPDATE auth_credentials
          SET email = $3, updated_at = now()
        WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, userId, nextEmail]
    );
    if (nextStatus === 'INACTIVE') {
      await client.query(
        `DELETE FROM auth_credentials WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, userId]
      );
      await client.query(
        `UPDATE refresh_sessions SET revoked_at = now()
          WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [tenantId, userId]
      );
      await client.query(
        `UPDATE api_client_keys SET revoked_at = now()
          WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [tenantId, userId]
      );
    }
    return result.rows[0];
  }

  async function deactivateUser(client, { tenantId, actor, userId }) {
    assertAdmin(actor);
    const before = await loadUser(client, tenantId, userId, true);
    await auditWriter(client, {
      tenantId,
      eventType: 'ADMIN_USER_DEACTIVATED',
      actorType: 'USER',
      actorId: actor.id || actor.user_id,
      beforeState: { user_id: userId, email: before.email, role: before.role, credentials_active: true },
      afterState: { user_id: userId, credentials_active: false }
    });
    await client.query(
      `DELETE FROM auth_credentials WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, userId]
    );
    await client.query(
      `UPDATE users SET status = 'INACTIVE', updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, userId]
    );
    await client.query(
      `UPDATE refresh_sessions SET revoked_at = now()
        WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [tenantId, userId]
    );
    await client.query(
      `UPDATE api_client_keys SET revoked_at = now()
        WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [tenantId, userId]
    );
    return { user_id: userId, status: 'INACTIVE', credentials_active: false };
  }

  return { createUser, deactivateUser, listUsers, updateUser };
}

module.exports = {
  ADMIN_ROLES,
  USER_ROLES,
  createUserManagement
};