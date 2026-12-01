'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { writeAudit } = require('./audit');
const { ACCESS_COOKIE, parseCookies } = require('./cookies');
const { ApiError, asyncHandler } = require('./errors');
const { beginPlatformTransaction, beginTenantTransaction } = require('./db');

function createRateLimiter(config) {
  const buckets = new Map();
  function consume(key) {
    const now = Date.now();
    const bucket = buckets.get(key) || { startedAt: now, count: 0 };
    if (now - bucket.startedAt >= config.rateLimitWindowMs) {
      bucket.startedAt = now;
      bucket.count = 0;
    }
    bucket.count += 1;
    buckets.set(key, bucket);
    if (bucket.count > config.rateLimitMax) throw new ApiError(429, 'RATE_LIMITED');
  }
  return (request, response, next) => {
    try {
      consume(`ip:${request.ip}`);
      const authorization = request.get('authorization');
      const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
      const cookieToken = parseCookies(request.headers.cookie)[ACCESS_COOKIE];
      const tenantId = jwt.decode(token || cookieToken)?.tenant_id;
      if (tenantId) consume(`tenant:${tenantId}`);
      next();
    } catch (error) {
      next(error);
    }
  };
}

function requestId(request, response, next) {
  response.locals.requestId = crypto.randomUUID();
  response.setHeader('X-Request-ID', response.locals.requestId);
  next();
}

function createProtectedMiddleware({ pool, config }) {
  const rateLimit = createRateLimiter(config);

  const authenticate = asyncHandler(async (request, response, next) => {
    const authorization = request.get('authorization');
    const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
    const cookieToken = parseCookies(request.headers.cookie)[ACCESS_COOKIE];
    const accessToken = bearer || cookieToken;
    if (!accessToken) throw new ApiError(401, 'AUTHENTICATION_FAILED');
    try {
      const claims = jwt.verify(accessToken, config.jwtSecret, { algorithms: ['HS256'] });
      if ((!claims.tenant_id && claims.role !== 'SUPER_ADMIN') || !claims.user_id || !claims.role || !claims.plan_id) {
        throw new Error('Missing required claims');
      }
      const valid = await pool.query(
        `SELECT validate_access_token($1, $2, $3) AS valid`,
        [claims.user_id, claims.tenant_id, claims.iat]
      );
      if (!valid.rows[0]?.valid) throw new Error('Access token revoked');
      request.auth = claims;
    } catch {
      if (!bearer || accessToken !== bearer) throw new ApiError(401, 'AUTHENTICATION_FAILED');
      const keyHash = crypto.createHash('sha256').update(bearer).digest('hex');
      const keyResult = await pool.query(`SELECT * FROM lookup_api_client_key($1)`, [keyHash]);
      const apiClient = keyResult.rows[0];
      if (!apiClient) throw new ApiError(401, 'AUTHENTICATION_FAILED');
      request.auth = {
        tenant_id: apiClient.tenant_id,
        user_id: apiClient.user_id,
        role: apiClient.role,
        plan_id: apiClient.plan_code,
        api_key_id: apiClient.key_id,
        type: 'api_key'
      };
    }
    next();
  });

  const resolveTenant = asyncHandler(async (request, response, next) => {
    if (request.auth.role === 'SUPER_ADMIN' && request.auth.tenant_id == null) {
      return next();
    }
    const tenant = await pool.query(
      `SELECT id, status FROM tenants WHERE id = $1`,
      [request.auth.tenant_id]
    );
    if (!tenant.rows[0]) throw new ApiError(401, 'AUTHENTICATION_FAILED');
    if (tenant.rows[0].status !== 'ACTIVE') throw new ApiError(403, 'TENANT_INACTIVE');
    response.locals.tenant = tenant.rows[0];
    next();
  });

  const openTransaction = asyncHandler(async (request, response, next) => {
    const client = await pool.connect();
    try {
      if (request.auth.role === 'SUPER_ADMIN' && request.auth.tenant_id == null) {
        await beginPlatformTransaction(client);
      } else {
        await beginTenantTransaction(client, request.auth.tenant_id);
      }
      if (request.auth.api_key_id) {
        await client.query(
          `UPDATE api_client_keys SET last_used_at = now()
            WHERE id = $1 AND tenant_id = $2`,
          [request.auth.api_key_id, request.auth.tenant_id]
        );
      }
      response.locals.dbClient = client;
      next();
    } catch (error) {
      client.release();
      throw error;
    }
  });

  const openPlatformTransaction = asyncHandler(async (request, response, next) => {
    const client = await pool.connect();
    try {
      await beginPlatformTransaction(client);
      response.locals.dbClient = client;
      next();
    } catch (error) {
      client.release();
      throw error;
    }
  });

  const entitlement = asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const subscriptionResult = await client.query(
      `SELECT s.plan_code, s.status, p.api_enabled, p.retention_years
         FROM tenant_subscriptions s
         JOIN plans p ON p.code = s.plan_code
        WHERE s.tenant_id = $1 AND s.period_end >= CURRENT_DATE
        ORDER BY s.period_end DESC
        LIMIT 1`,
      [request.auth.tenant_id]
    );
    const subscription = subscriptionResult.rows[0];
    if (!subscription || subscription.status !== 'ACTIVE') {
      if (request.method !== 'GET') throw new ApiError(402, 'SUBSCRIPTION_SUSPENDED');
    }
    if (!subscription?.api_enabled) throw new ApiError(403, 'ENTITLEMENT_DENIED');
    if (request.requiredAgent) {
      const agent = await client.query(
        `SELECT 1 FROM plan_agents WHERE plan_code = $1 AND agent_code = $2`,
        [subscription.plan_code, request.requiredAgent]
      );
      if (!agent.rows[0]) throw new ApiError(403, 'ENTITLEMENT_DENIED');
    }
    response.locals.subscription = subscription;
    next();
  });

  function requireRoles(roles) {
    return (request, response, next) => {
      if (roles && !roles.includes(request.auth.role)) {
        return next(new ApiError(403, 'PERMISSION_DENIED'));
      }
      next();
    };
  }

  function requirePlatformAdmin(request, response, next) {
    if (request.auth.role !== 'SUPER_ADMIN' || request.auth.tenant_id != null) {
      return next(new ApiError(403, 'PERMISSION_DENIED'));
    }
    next();
  }

  const finalize = asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    if (!client) throw new Error('Missing transaction client');
    if (!response.locals.result || (!response.locals.auditEvent && !response.locals.auditEvents?.length)) {
      throw new Error('Handler did not provide a response and audit event');
    }
    const auditEvents = response.locals.auditEvents || [response.locals.auditEvent];
    for (const auditEvent of auditEvents) {
      await writeAudit(client, {
        tenantId: request.auth.tenant_id,
        actorType: 'USER',
        actorId: request.auth.user_id,
        ...auditEvent
      });
    }
    await client.query('COMMIT');
    client.release();
    response.locals.dbClient = null;
    const result = response.locals.result;
    response.status(result.status).json({ ...result.body, request_id: response.locals.requestId });
    if (response.locals.afterCommit) {
      Promise.resolve(response.locals.afterCommit()).catch((error) => {
        console.error(`Post-commit operation failed: ${error.message}`);
      });
    }
  });

  return {
    rateLimit,
    requestId,
    authenticate,
    resolveTenant,
    openTransaction,
    openPlatformTransaction,
    entitlement,
    requirePlatformAdmin,
    requireRoles,
    finalize
  };
}

module.exports = { createProtectedMiddleware, requestId };