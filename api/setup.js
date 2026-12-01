'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const express = require('express');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');
const { beginTenantTransaction } = require('./db');

const SETUP_LOCK_KEY = 'control-desk:first-admin-setup';
const MIN_PASSWORD_LENGTH = 12;

function validateInput(body) {
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  if (!email || !email.includes('@')) {
    throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['email'] });
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError(400, 'VALIDATION_FAILED', {
      fields: ['password'],
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
    });
  }
  return { email, password };
}

function validatePassword(body) {
  const password = String(body?.password || '');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError(400, 'VALIDATION_FAILED', {
      fields: ['password'],
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
    });
  }
  return password;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function setupRouter({ pool }) {
  const router = express.Router();

  router.get('/', asyncHandler(async (request, response) => {
    if (request.query.token) {
      const invite = await pool.query(
        `SELECT * FROM lookup_user_setup_token($1)`,
        [hashToken(request.query.token)]
      );
      const row = invite.rows[0];
      return response.json({
        available: Boolean(row),
        mode: 'invite',
        user: row ? { email: row.email, role: row.role } : null
      });
    }
    const result = await pool.query(
      `SELECT COUNT(*)::int AS super_admin_count
         FROM users
        WHERE role = 'SUPER_ADMIN'`
    );
    response.json({ available: result.rows[0].super_admin_count === 0 });
  }));

  router.post('/', asyncHandler(async (request, response) => {
    if (request.body?.token) {
      const password = validatePassword(request.body);
      const passwordHash = await bcrypt.hash(password, 12);
      const tokenHash = hashToken(request.body.token);
      const lookup = await pool.query(`SELECT * FROM lookup_user_setup_token($1)`, [tokenHash]);
      const invitation = lookup.rows[0];
      if (!invitation) throw new ApiError(400, 'SETUP_TOKEN_INVALID');
      const client = await pool.connect();
      try {
        await beginTenantTransaction(client, invitation.tenant_id);
        const locked = await client.query(
          `SELECT t.id, t.user_id, u.email, u.role
             FROM user_setup_tokens t
             JOIN users u ON u.id = t.user_id AND u.tenant_id = t.tenant_id
            WHERE t.id = $1 AND t.token_hash = $2
              AND t.used_at IS NULL AND t.expires_at > now()
            FOR UPDATE`,
          [invitation.token_id, tokenHash]
        );
        const user = locked.rows[0];
        if (!user) throw new ApiError(400, 'SETUP_TOKEN_INVALID');
        await client.query(
          `INSERT INTO auth_credentials (user_id, tenant_id, email, password_hash)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id) DO UPDATE
             SET email = EXCLUDED.email, password_hash = EXCLUDED.password_hash,
                 updated_at = now()`,
          [user.user_id, invitation.tenant_id, user.email, passwordHash]
        );
        await client.query(
          `UPDATE users SET status = 'ACTIVE', updated_at = now()
            WHERE id = $1 AND tenant_id = $2`,
          [user.user_id, invitation.tenant_id]
        );
        await client.query(
          `UPDATE user_setup_tokens SET used_at = now() WHERE id = $1`,
          [invitation.token_id]
        );
        await writeAudit(client, {
          tenantId: invitation.tenant_id,
          eventType: 'USER_CREDENTIAL_ESTABLISHED',
          actorType: 'USER',
          actorId: user.user_id,
          afterState: { user_id: user.user_id, role: user.role }
        });
        await client.query('COMMIT');
        return response.status(201).json({ status: 'CREDENTIAL_ESTABLISHED' });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }
    const { email, password } = validateInput(request.body);
    const client = await pool.connect();
    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);

    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
        [SETUP_LOCK_KEY]
      );
      await client.query('SET LOCAL ROLE platform_admin');
      const existing = await client.query(
        `SELECT COUNT(*)::int AS super_admin_count
           FROM users
          WHERE role = 'SUPER_ADMIN'`
      );
      if (existing.rows[0].super_admin_count > 0) {
        await client.query('ROLLBACK');
        return response.status(409).json({
          error: { code: 'SETUP_ALREADY_COMPLETED' }
        });
      }

      await client.query(
        `INSERT INTO users (id, tenant_id, email, role)
         VALUES ($1, NULL, $2, 'SUPER_ADMIN')`,
        [userId, email]
      );
      await client.query(
        `INSERT INTO auth_credentials (user_id, tenant_id, email, password_hash)
         VALUES ($1, NULL, $2, $3)`,
        [userId, email, passwordHash]
      );
      await writeAudit(client, {
        tenantId: null,
        eventType: 'PLATFORM_ADMIN_CREATED',
        actorType: 'USER',
        actorId: userId,
        afterState: { user_id: userId, role: 'SUPER_ADMIN' }
      });
      await client.query('COMMIT');
      return response.status(201).json({
        status: 'SETUP_COMPLETED',
        user: { id: userId, email, role: 'SUPER_ADMIN' }
      });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }));

  return router;
}

module.exports = { MIN_PASSWORD_LENGTH, setupRouter };