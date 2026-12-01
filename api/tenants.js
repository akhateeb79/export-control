'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');

function hashToken(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function clean(value, max = 200) {
  if (value === undefined || value === null) return null;
  const result = String(value).trim();
  return result ? result.slice(0, max) : null;
}

function tenantRouter({ middleware }) {
  const router = express.Router();
  const chain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(['COMPLIANCE_ADMIN'])
  ];
  const organisationChain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN'])
  ];
  const adminOrganisationChain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(['COMPLIANCE_ADMIN'])
  ];

  async function readOrganisation(client, tenantId) {
    const result = await client.query(
      `SELECT id, name, company_name, country_of_incorporation, registration_number,
              primary_compliance_email, bafa_form_reference, retention_acknowledged
         FROM tenants
        WHERE id = $1`,
      [tenantId]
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

  router.get('/me/organisation', ...organisationChain, asyncHandler(async (request, response) => {
    await finishRead(request, response, async (client) => ({ organisation: await readOrganisation(client, request.auth.tenant_id) }));
  }));

  router.patch('/me/organisation', ...organisationChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const companyName = clean(request.body?.company_name, 200);
    const country = clean(request.body?.country_of_incorporation, 120);
    const registrationNumber = clean(request.body?.registration_number, 120);
    const complianceEmail = clean(request.body?.primary_compliance_email, 200);
    const bafaReference = clean(request.body?.bafa_form_reference, 120);
    if (!companyName) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['company_name'] });
    if (complianceEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(complianceEmail)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['primary_compliance_email'] });
    }
    const before = await readOrganisation(client, request.auth.tenant_id);
    await client.query(
      `UPDATE tenants
          SET name = $2, company_name = $2, country_of_incorporation = $3,
              registration_number = $4, primary_compliance_email = $5,
              bafa_form_reference = $6, updated_at = now()
        WHERE id = $1`,
      [request.auth.tenant_id, companyName, country, registrationNumber, complianceEmail, bafaReference]
    );
    response.locals.result = { status: 200, body: { organisation: await readOrganisation(client, request.auth.tenant_id) } };
    response.locals.auditEvent = {
      eventType: 'ORGANISATION_PROFILE_UPDATED',
      beforeState: { company_name: before.company_name || before.name, country_of_incorporation: before.country_of_incorporation, registration_number: before.registration_number, primary_compliance_email: before.primary_compliance_email, bafa_form_reference: before.bafa_form_reference },
      afterState: { company_name: companyName, country_of_incorporation: country, registration_number: registrationNumber, primary_compliance_email: complianceEmail, bafa_form_reference: bafaReference }
    };
    next();
  }), middleware.finalize);

  router.get('/me/api-credentials', ...organisationChain, asyncHandler(async (request, response) => {
    await finishRead(request, response, async (client) => {
      const result = await client.query(
        `SELECT id, key_prefix, created_at, last_used_at, expires_at, revoked_at
           FROM api_client_keys
          WHERE tenant_id = $1
          ORDER BY created_at DESC`,
        [request.auth.tenant_id]
      );
      return { credentials: result.rows };
    });
  }));

  router.post('/me/api-credentials', ...adminOrganisationChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const keyId = crypto.randomUUID();
    const secret = crypto.randomBytes(32).toString('base64url');
    const apiKey = `ecp_${keyId.slice(0, 8)}_${secret}`;
    const userId = crypto.randomUUID();
    const email = `api-client-${keyId.slice(0, 12)}@local.invalid`;
    await client.query(
      `INSERT INTO users (id, tenant_id, email, role, full_name)
       VALUES ($1, $2, $3, 'API_CLIENT', $4)`,
      [userId, request.auth.tenant_id, email, `API client ${keyId.slice(0, 8)}`]
    );
    await client.query(
      `INSERT INTO api_client_keys (id, tenant_id, user_id, key_hash, key_prefix, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [keyId, request.auth.tenant_id, userId, hashToken(apiKey), apiKey.slice(0, 20), request.auth.user_id]
    );
    response.locals.result = { status: 201, body: { credential: { id: keyId, key_prefix: apiKey.slice(0, 20), created_at: new Date().toISOString() }, api_key: apiKey } };
    response.locals.auditEvent = { eventType: 'API_CREDENTIAL_GENERATED', afterState: { key_id: keyId, key_prefix: apiKey.slice(0, 20) } };
    next();
  }), middleware.finalize);

  router.delete('/me/api-credentials/:id', ...adminOrganisationChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const result = await client.query(
      `UPDATE api_client_keys
          SET revoked_at = COALESCE(revoked_at, now())
        WHERE id = $1 AND tenant_id = $2
        RETURNING id, key_prefix, revoked_at`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = { status: 200, body: { success: true, credential: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'API_CREDENTIAL_REVOKED', afterState: { key_id: result.rows[0].id, key_prefix: result.rows[0].key_prefix } };
    next();
  }), middleware.finalize);

  router.post('/retention-acknowledge', ...chain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    if (!request.auth.tenant_id) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenant_id'] });
    await client.query(
      `UPDATE tenants
          SET retention_acknowledged = TRUE,
              retention_acknowledged_by = $2,
              retention_acknowledged_at = now(),
              updated_at = now()
        WHERE id = $1`,
      [request.auth.tenant_id, request.auth.user_id]
    );
    response.locals.result = {
      status: 200,
      body: {
        user: {
          tenant_id: request.auth.tenant_id,
          user_id: request.auth.user_id,
          email: request.auth.email,
          display_name: request.auth.display_name || request.auth.email,
          role: request.auth.role,
          plan_id: request.auth.plan_id,
          retention_acknowledged: true
        }
      }
    };
    response.locals.auditEvent = {
      eventType: 'RETENTION_OBLIGATION_ACKNOWLEDGED',
      afterState: {
        acknowledged_by: request.auth.user_id,
        acknowledged_at: new Date().toISOString()
      }
    };
    next();
  }), middleware.finalize);

  return router;
}

module.exports = { tenantRouter };