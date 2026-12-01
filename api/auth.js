'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const express = require('express');
const jwt = require('jsonwebtoken');
const { writeAudit } = require('./audit');
const { clearAuthCookies, parseCookies, REFRESH_COOKIE, setAuthCookies } = require('./cookies');
const { ApiError, asyncHandler } = require('./errors');
const { beginPlatformTransaction, beginTenantTransaction, uuidV7 } = require('./db');

function refreshHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function requiresMfa(role, mfaEnabled = true) {
  return mfaEnabled && ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'COMPLIANCE_VIEWER', 'CLIENT_ADMIN', 'SUPER_ADMIN'].includes(role);
}

function base32Decode(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of String(value || '').replace(/=|\s/g, '').toUpperCase()) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new ApiError(401, 'MFA_INVALID');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) {
    bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  }
  return Buffer.from(bytes);
}

function validTotp(secret, code, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code || ''))) return false;
  const key = base32Decode(secret);
  for (const offset of [-1, 0, 1]) {
    const counter = Math.floor(now / 30_000) + offset;
    const input = Buffer.alloc(8);
    input.writeBigUInt64BE(BigInt(counter));
    const digest = crypto.createHmac('sha1', key).update(input).digest();
    const position = digest[digest.length - 1] & 0x0f;
    const otp = ((digest.readUInt32BE(position) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(otp), Buffer.from(String(code)))) return true;
  }
  return false;
}

async function activeSubscription(client, tenantId) {
  const tenant = await client.query(`SELECT status FROM tenants WHERE id = $1`, [tenantId]);
  if (!tenant.rows[0] || tenant.rows[0].status !== 'ACTIVE') {
    throw new ApiError(403, 'TENANT_INACTIVE');
  }
  const result = await client.query(
    `SELECT s.plan_code, s.status, p.api_enabled
       FROM tenant_subscriptions s
       JOIN plans p ON p.code = s.plan_code
      WHERE s.tenant_id = $1
        AND s.period_end >= CURRENT_DATE
      ORDER BY s.period_end DESC
      LIMIT 1`,
    [tenantId]
  );
  const subscription = result.rows[0];
  if (!subscription || subscription.status !== 'ACTIVE' || !subscription.api_enabled) {
    throw new ApiError(402, 'SUBSCRIPTION_SUSPENDED');
  }
  return subscription;
}

function issueAccessToken(config, user, planId) {
  return jwt.sign({
    tenant_id: user.tenant_id,
    user_id: user.id,
    email: user.email,
    display_name: user.display_name || user.email,
    role: user.role,
    plan_id: planId,
    retention_acknowledged: user.retention_acknowledged ?? null
  }, config.jwtSecret, { algorithm: 'HS256', expiresIn: config.accessTokenTtl });
}

async function issueTokens(client, config, user, planId) {
  const accessToken = issueAccessToken(config, user, planId);
  const sessionId = uuidV7();
  const refreshToken = jwt.sign({
    tenant_id: user.tenant_id,
    user_id: user.id,
    role: user.role,
    plan_id: planId,
    session_id: sessionId,
    type: 'refresh'
  }, config.refreshSecret, { algorithm: 'HS256', expiresIn: config.refreshTokenTtl });
  const decoded = jwt.decode(refreshToken);
  await client.query(
    `INSERT INTO refresh_sessions (id, tenant_id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, to_timestamp($5))`,
    [sessionId, user.tenant_id, user.id, refreshHash(refreshToken), decoded.exp]
  );
  return {
    accessToken,
    refreshToken,
    expiresIn: 900,
    user: {
      tenant_id: user.tenant_id,
      user_id: user.id,
      email: user.email,
      display_name: user.display_name || user.full_name || user.email,
      full_name: user.full_name || user.display_name || user.email,
      job_title: user.job_title || null,
      notification_preferences: user.notification_preferences || {},
      role: user.role,
       plan_id: planId,
       retention_acknowledged: user.retention_acknowledged ?? null
    }
  };
}

async function loadCredential(pool, email) {
  const result = await pool.query(
    `SELECT user_id, tenant_id, email, password_hash
       FROM lookup_auth_credential($1)`,
    [String(email || '').trim().toLowerCase()]
  );
  return result.rows[0] || null;
}

function authRouter({ pool, config, baseMiddleware }) {
  const router = express.Router();
  router.use(baseMiddleware.rateLimit, baseMiddleware.requestId);

  router.post('/login', asyncHandler(async (request, response) => {
    const { email, password } = request.body || {};
    if (!email || !password) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['email', 'password'] });
    const credential = await loadCredential(pool, email);
    if (!credential || !(await bcrypt.compare(password, credential.password_hash))) {
      throw new ApiError(401, 'AUTHENTICATION_FAILED');
    }

    const client = await pool.connect();
    try {
      if (credential.tenant_id == null) {
        await beginPlatformTransaction(client);
      } else {
        await beginTenantTransaction(client, credential.tenant_id);
      }
      const userResult = await client.query(
         `SELECT u.id, u.tenant_id, u.email, u.full_name, u.job_title, u.notification_preferences,
                 COALESCE(NULLIF(u.full_name, ''), NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS display_name,
                  u.role, c.mfa_enabled,
                  COALESCE(t.retention_acknowledged, FALSE) AS retention_acknowledged
           FROM users u
           JOIN auth_credentials c ON c.user_id = u.id
            LEFT JOIN tenants t ON t.id = u.tenant_id
          WHERE u.id = $1`,
        [credential.user_id]
      );
      const user = userResult.rows[0];
      if (!user) throw new ApiError(401, 'AUTHENTICATION_FAILED');
      const subscription = user.role === 'SUPER_ADMIN' && user.tenant_id == null
        ? { plan_code: 'PLATFORM' }
        : await activeSubscription(client, user.tenant_id);

      if (requiresMfa(user.role, user.mfa_enabled)) {
        const mfaToken = jwt.sign({
          tenant_id: user.tenant_id,
          user_id: user.id,
          role: user.role,
          plan_id: subscription.plan_code,
          type: 'mfa'
        }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '5m' });
        await writeAudit(client, {
          tenantId: user.tenant_id, eventType: 'AUTH_MFA_CHALLENGED',
          actorType: 'USER', actorId: user.id, afterState: { request_id: response.locals.requestId }
        });
        await client.query('COMMIT');
        return response.status(200).json({ mfa_required: true, mfa_token: mfaToken, request_id: response.locals.requestId });
      }

      const tokens = await issueTokens(client, config, user, subscription.plan_code);
      const sessionId = jwt.decode(tokens.refreshToken).session_id;
      await client.query(
        `UPDATE refresh_sessions
            SET last_active_at = now(), ip_address = $2, user_agent = $3
          WHERE id = $1`,
        [sessionId, request.ip || null, request.get('user-agent') || null]
      );
      await writeAudit(client, {
        tenantId: user.tenant_id, eventType: 'AUTH_LOGIN',
        actorType: 'USER', actorId: user.id, afterState: { request_id: response.locals.requestId }
      });
      await client.query('COMMIT');
      setAuthCookies(response, tokens);
      return response.status(200).json({
        user: tokens.user,
        expires_in: tokens.expiresIn,
        mfa_required: false,
        request_id: response.locals.requestId
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.post('/mfa/verify', asyncHandler(async (request, response) => {
    const { mfa_token: mfaToken, code } = request.body || {};
    let challenge;
    try {
      challenge = jwt.verify(mfaToken, config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw new ApiError(401, 'AUTHENTICATION_FAILED');
    }
    if (challenge.type !== 'mfa') throw new ApiError(401, 'AUTHENTICATION_FAILED');

    const client = await pool.connect();
    try {
      if (challenge.tenant_id == null) {
        await beginPlatformTransaction(client);
      } else {
        await beginTenantTransaction(client, challenge.tenant_id);
      }
      const result = await client.query(
        `SELECT u.id, u.tenant_id, u.email,
               COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS display_name,
                u.role, c.mfa_secret, c.mfa_enabled,
                COALESCE(t.retention_acknowledged, FALSE) AS retention_acknowledged
           FROM users u JOIN auth_credentials c ON c.user_id = u.id
            LEFT JOIN tenants t ON t.id = u.tenant_id
          WHERE u.id = $1`,
        [challenge.user_id]
      );
      const user = result.rows[0];
      if (!user || !user.mfa_enabled || !user.mfa_secret || !validTotp(user.mfa_secret, code)) {
        throw new ApiError(401, 'MFA_INVALID');
      }
      const subscription = user.role === 'SUPER_ADMIN' && user.tenant_id == null
        ? { plan_code: 'PLATFORM' }
        : await activeSubscription(client, user.tenant_id);
      const tokens = await issueTokens(client, config, user, subscription.plan_code);
      await writeAudit(client, {
        tenantId: user.tenant_id, eventType: 'AUTH_MFA_VERIFIED',
        actorType: 'USER', actorId: user.id, afterState: { request_id: response.locals.requestId }
      });
      await client.query('COMMIT');
      setAuthCookies(response, tokens);
      return response.status(200).json({
        user: tokens.user,
        expires_in: tokens.expiresIn,
        request_id: response.locals.requestId
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.get('/session', baseMiddleware.authenticate, asyncHandler(async (request, response) => {
    const retention = request.auth.tenant_id == null
      ? null
      : await pool.query(`SELECT retention_acknowledged FROM tenants WHERE id = $1`, [request.auth.tenant_id]);
    response.status(200).json({
      user: {
        tenant_id: request.auth.tenant_id,
        user_id: request.auth.user_id,
        email: request.auth.email,
        display_name: request.auth.display_name || request.auth.email,
        role: request.auth.role,
         plan_id: request.auth.plan_id,
         retention_acknowledged: retention?.rows[0]?.retention_acknowledged
           ?? request.auth.retention_acknowledged
           ?? null
      },
      request_id: response.locals.requestId
    });
  }));

  router.post('/refresh', asyncHandler(async (request, response) => {
    const refreshToken = parseCookies(request.headers.cookie)[REFRESH_COOKIE];
    if (!refreshToken) throw new ApiError(401, 'AUTHENTICATION_FAILED');
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, config.refreshSecret, { algorithms: ['HS256'] });
    } catch {
      throw new ApiError(401, 'AUTHENTICATION_FAILED');
    }
    if (decoded.type !== 'refresh' || !decoded.session_id) throw new ApiError(401, 'AUTHENTICATION_FAILED');

    const client = await pool.connect();
    try {
      if (decoded.tenant_id == null) {
        await beginPlatformTransaction(client);
      } else {
        await beginTenantTransaction(client, decoded.tenant_id);
      }
      const session = await client.query(
        `SELECT id FROM refresh_sessions
          WHERE id = $1 AND user_id = $2 AND token_hash = $3
            AND revoked_at IS NULL AND expires_at > now()
          FOR UPDATE`,
        [decoded.session_id, decoded.user_id, refreshHash(refreshToken)]
      );
      if (!session.rows[0]) throw new ApiError(401, 'AUTHENTICATION_FAILED');
      const userResult = await client.query(
        `SELECT users.id, users.tenant_id, users.email, users.full_name, users.job_title, users.notification_preferences,
                COALESCE(NULLIF(users.full_name, ''), NULLIF(to_jsonb(users)->>'display_name', ''), users.email) AS display_name,
                users.role,
                COALESCE(t.retention_acknowledged, FALSE) AS retention_acknowledged
           FROM users
           LEFT JOIN tenants t ON t.id = users.tenant_id
          WHERE users.id = $1`,
        [decoded.user_id]
      );
      const user = userResult.rows[0];
      if (!user) throw new ApiError(401, 'AUTHENTICATION_FAILED');
      const subscription = user.role === 'SUPER_ADMIN' && user.tenant_id == null
        ? { plan_code: 'PLATFORM' }
        : await activeSubscription(client, user.tenant_id);
      const tokens = await issueTokens(client, config, user, subscription.plan_code);
      const newSession = jwt.decode(tokens.refreshToken).session_id;
      await client.query(
        `UPDATE refresh_sessions
            SET last_active_at = now(), ip_address = $2, user_agent = $3
          WHERE id = $1`,
        [newSession, request.ip || null, request.get('user-agent') || null]
      );
      await client.query(`UPDATE refresh_sessions SET revoked_at = now(), replaced_by = $2 WHERE id = $1`, [decoded.session_id, newSession]);
      await writeAudit(client, {
        tenantId: user.tenant_id, eventType: 'AUTH_REFRESHED',
        actorType: 'USER', actorId: user.id, afterState: { request_id: response.locals.requestId }
      });
      await client.query('COMMIT');
      setAuthCookies(response, tokens);
      return response.status(200).json({
        user: tokens.user,
        expires_in: tokens.expiresIn,
        request_id: response.locals.requestId
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.post('/logout', asyncHandler(async (request, response) => {
    const refreshToken = parseCookies(request.headers.cookie)[REFRESH_COOKIE];
    let client;
    try {
      if (refreshToken) {
        let decoded;
        try {
          decoded = jwt.verify(refreshToken, config.refreshSecret, { algorithms: ['HS256'] });
        } catch {
          decoded = null;
        }
        if (decoded?.type === 'refresh' && decoded.session_id) {
          client = await pool.connect();
          if (decoded.tenant_id == null) {
            await beginPlatformTransaction(client);
          } else {
            await beginTenantTransaction(client, decoded.tenant_id);
          }
          const revoked = await client.query(
            `UPDATE refresh_sessions
                SET revoked_at = now()
              WHERE id = $1 AND user_id = $2 AND token_hash = $3
                AND revoked_at IS NULL
            RETURNING user_id, tenant_id`,
            [decoded.session_id, decoded.user_id, refreshHash(refreshToken)]
          );
          if (revoked.rows[0]) {
            await writeAudit(client, {
              tenantId: revoked.rows[0].tenant_id,
              eventType: 'AUTH_LOGOUT',
              actorType: 'USER',
              actorId: revoked.rows[0].user_id,
              afterState: { request_id: response.locals.requestId }
            });
          }
          await client.query('COMMIT');
        }
      }
    } catch (error) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // The transaction may already have completed.
        }
      }
      throw error;
    } finally {
      if (client) client.release();
      clearAuthCookies(response);
    }
    return response.status(200).json({ signed_out: true, request_id: response.locals.requestId });
  }));

  return router;
}

module.exports = { authRouter, requiresMfa };