'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const express = require('express');
const jwt = require('jsonwebtoken');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');
const { parseCookies, REFRESH_COOKIE } = require('./cookies');

function currentRefreshSession(request, config) {
  const token = parseCookies(request.headers.cookie)[REFRESH_COOKIE];
  if (!token) return null;
  try {
    const claims = jwt.verify(token, config.refreshSecret, { algorithms: ['HS256'] });
    return claims.user_id === request.auth.user_id ? claims.session_id : null;
  } catch {
    return null;
  }
}

function text(value, max = 200) {
  if (value === undefined || value === null) return null;
  const result = String(value).trim();
  return result ? result.slice(0, max) : null;
}

async function readUser(client, userId) {
  const result = await client.query(
    `SELECT u.id, u.tenant_id, u.email, u.full_name, u.job_title,
            COALESCE(NULLIF(u.full_name, ''), NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS display_name,
            u.role, u.notification_preferences,
            t.name AS tenant_name,
            COALESCE(t.retention_acknowledged, FALSE) AS retention_acknowledged
       FROM users u
       LEFT JOIN tenants t ON t.id = u.tenant_id
      WHERE u.id = $1`,
    [userId]
  );
  if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
  return result.rows[0];
}

async function finishRead(request, response, operation) {
  const client = response.locals.dbClient;
  try {
    const body = await operation(client);
    await client.query('COMMIT');
    client.release();
    response.locals.dbClient = null;
    response.status(200).json({ ...body, request_id: response.locals.requestId });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    response.locals.dbClient = null;
    throw error;
  }
}

function userRouter({ middleware, config }) {
  const router = express.Router();
  const readChain = [middleware.authenticate, middleware.resolveTenant, middleware.openTransaction];
  const writeChain = [...readChain];

  router.get('/me', ...readChain, asyncHandler(async (request, response) => {
    await finishRead(request, response, async (client) => ({ user: await readUser(client, request.auth.user_id) }));
  }));

  router.patch('/me/profile', ...writeChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const fullName = text(request.body?.full_name, 160);
    const jobTitle = text(request.body?.job_title, 160);
    if (!fullName) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['full_name'] });
    await client.query(
      `UPDATE users
          SET full_name = $2, job_title = $3, updated_at = now()
        WHERE id = $1`,
      [request.auth.user_id, fullName, jobTitle]
    );
    response.locals.result = { status: 200, body: { user: await readUser(client, request.auth.user_id) } };
    response.locals.auditEvent = { eventType: 'PROFILE_UPDATED', afterState: { full_name: fullName, job_title: jobTitle } };
    next();
  }), middleware.finalize);

  router.patch('/me/password', ...writeChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const currentPassword = String(request.body?.current_password || '');
    const newPassword = String(request.body?.new_password || '');
    const confirmPassword = String(request.body?.confirm_password || '');
    const fields = [];
    if (!currentPassword) fields.push('current_password');
    if (!newPassword) fields.push('new_password');
    if (!confirmPassword) fields.push('confirm_password');
    if (fields.length || newPassword !== confirmPassword || !/(?=.*[A-Z])(?=.*\d).{8,}/.test(newPassword)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: fields.length ? fields : ['new_password', 'confirm_password'] });
    }
    const credential = await client.query(`SELECT password_hash FROM auth_credentials WHERE user_id = $1`, [request.auth.user_id]);
    if (!credential.rows[0] || !(await bcrypt.compare(currentPassword, credential.rows[0].password_hash))) {
      throw new ApiError(400, 'CURRENT_PASSWORD_INVALID');
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await client.query(
      `UPDATE auth_credentials SET password_hash = $2, updated_at = now() WHERE user_id = $1`,
      [request.auth.user_id, passwordHash]
    );
    const currentSessionId = currentRefreshSession(request, config);
    await client.query(
      `UPDATE refresh_sessions
          SET revoked_at = COALESCE(revoked_at, now())
        WHERE user_id = $1
          AND id IS DISTINCT FROM $2::uuid
          AND revoked_at IS NULL`,
      [request.auth.user_id, currentSessionId]
    );
    response.locals.result = { status: 200, body: { success: true } };
    response.locals.auditEvent = { eventType: 'PASSWORD_CHANGED', afterState: { other_sessions_invalidated: true } };
    next();
  }), middleware.finalize);

  router.patch('/me/notification-preferences', ...writeChain, asyncHandler(async (request, response, next) => {
    const preferences = request.body?.preferences;
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['preferences'] });
    }
    const sanitized = Object.fromEntries(Object.entries(preferences).map(([eventType, value]) => [
      String(eventType).slice(0, 80),
      { in_app: value?.in_app !== false, email: value?.email !== false }
    ]));
    const client = response.locals.dbClient;
    await client.query(`UPDATE users SET notification_preferences = $2::jsonb, updated_at = now() WHERE id = $1`, [request.auth.user_id, JSON.stringify(sanitized)]);
    response.locals.result = { status: 200, body: { preferences: sanitized } };
    response.locals.auditEvent = { eventType: 'NOTIFICATION_PREFERENCES_UPDATED', afterState: { event_types: Object.keys(sanitized) } };
    next();
  }), middleware.finalize);

  router.get('/me/sessions', ...readChain, asyncHandler(async (request, response) => {
    await finishRead(request, response, async (client) => {
      const currentSessionId = currentRefreshSession(request, config);
      if (currentSessionId) {
        await client.query(`UPDATE refresh_sessions SET last_active_at = now() WHERE id = $1 AND user_id = $2`, [currentSessionId, request.auth.user_id]);
      }
      const result = await client.query(
        `SELECT id, created_at, last_active_at, ip_address, user_agent
           FROM refresh_sessions
          WHERE user_id = $1
            AND revoked_at IS NULL
            AND expires_at > now()
          ORDER BY last_active_at DESC, created_at DESC`,
        [request.auth.user_id]
      );
      return { sessions: result.rows.map((session) => ({ ...session, is_current: session.id === currentSessionId })), current_session_id: currentSessionId };
    });
  }));

  router.delete('/me/sessions/others', ...writeChain, asyncHandler(async (request, response, next) => {
    const currentSessionId = currentRefreshSession(request, config);
    const client = response.locals.dbClient;
    const result = await client.query(
      `UPDATE refresh_sessions
          SET revoked_at = COALESCE(revoked_at, now())
        WHERE user_id = $1
          AND id IS DISTINCT FROM $2::uuid
          AND revoked_at IS NULL`,
      [request.auth.user_id, currentSessionId]
    );
    response.locals.result = { status: 200, body: { invalidated_count: result.rowCount } };
    response.locals.auditEvent = { eventType: 'OTHER_SESSIONS_INVALIDATED', afterState: { invalidated_count: result.rowCount } };
    next();
  }), middleware.finalize);

  return router;
}

module.exports = { userRouter };