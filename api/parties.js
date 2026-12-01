'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { ApiError, asyncHandler } = require('./errors');

const PARTY_ROLES = ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'CLIENT_ADMIN', 'API_CLIENT', 'SUPER_ADMIN'];
const PARTY_READ_ROLES = [...PARTY_ROLES, 'COMPLIANCE_VIEWER'];

function partyRouter({ middleware }) {
  const router = express.Router();
  const chain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(PARTY_ROLES)
  ];
  const readChain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(PARTY_READ_ROLES)
  ];

  router.get('/', ...readChain, asyncHandler(async (request, response, next) => {
    const query = String(request.query.q || '').trim();
    const limit = Math.min(100, Math.max(1, Number.parseInt(request.query.limit || '50', 10)));
    const params = [request.auth.tenant_id];
    let search = '';
    if (query) {
      params.push(`%${query}%`);
      search = `AND (
        p.legal_name ILIKE $2 OR p.original_script_name ILIKE $2
        OR p.arabic_name ILIKE $2
        OR p.registration_no ILIKE $2 OR p.country_code ILIKE $2
      )`;
    }
    params.push(limit);
    const result = await response.locals.dbClient.query(
       `SELECT p.id, p.legal_name, p.arabic_name, p.name_script, p.original_script_name,
              p.country_code, p.address, p.address_type, p.registration_no,
              p.incorporated_on, p.website
         FROM parties p
        WHERE p.tenant_id = $1
          ${search}
        ORDER BY p.legal_name, p.id
        LIMIT $${params.length}`,
      params
    );
    response.locals.result = { status: 200, body: { parties: result.rows } };
    response.locals.auditEvent = {
      eventType: 'PARTY_LIST_VIEWED',
      afterState: { query: query || null, count: result.rowCount }
    };
    next();
  }), middleware.finalize);

  router.post('/', ...chain, asyncHandler(async (request, response, next) => {
    const {
      legal_name: legalName,
      arabic_name: arabicName,
      name_script: nameScript = 'LATIN',
      original_script_name: originalScriptName,
      country_code: countryCode,
      address,
      address_type: addressType,
      registration_no: registrationNo,
      incorporated_on: incorporatedOn,
      website
    } = request.body || {};
    if (!String(legalName || '').trim()) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['legal_name'] });
    }
    if (!['LATIN', 'ARABIC'].includes(String(nameScript).toUpperCase())) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['name_script'] });
    }
    const client = response.locals.dbClient;
    if (countryCode) {
      const country = await client.query(
        `SELECT 1 FROM countries WHERE code = $1 AND is_active = TRUE`,
        [String(countryCode).toUpperCase()]
      );
      if (!country.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['country_code'] });
    }
    const id = crypto.randomUUID();
    const result = await client.query(
      `INSERT INTO parties (
         id, tenant_id, legal_name, arabic_name, name_script, original_script_name,
         country_code, address, address_type, registration_no, incorporated_on, website
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id, legal_name, arabic_name, name_script, original_script_name, country_code,
                 address, address_type, registration_no, incorporated_on, website`,
      [
        id,
        request.auth.tenant_id,
        String(legalName).trim(),
         arabicName ? String(arabicName).trim() : null,
        String(nameScript).toUpperCase(),
        originalScriptName || null,
        countryCode ? String(countryCode).toUpperCase() : null,
        address || null,
        addressType || null,
        registrationNo || null,
        incorporatedOn || null,
         website || null
      ]
    );
    response.locals.result = { status: 201, body: { party: result.rows[0] } };
    response.locals.auditEvent = {
      eventType: 'PARTY_CREATED',
      afterState: { party_id: id, legal_name: result.rows[0].legal_name }
    };
    next();
  }), middleware.finalize);

  router.get('/:id', ...readChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const [partyResult, ownerResult] = await Promise.all([
      client.query(
         `SELECT id, legal_name, arabic_name, name_script, original_script_name, country_code,
                address, address_type, registration_no, incorporated_on, website
           FROM parties
          WHERE tenant_id = $1 AND id = $2`,
        [request.auth.tenant_id, request.params.id]
      ),
      client.query(
        `SELECT id, owner_name, ownership_pct, source
           FROM party_owners
          WHERE tenant_id = $1 AND party_id = $2
          ORDER BY ownership_pct DESC NULLS LAST, owner_name`,
        [request.auth.tenant_id, request.params.id]
      )
    ]);
    if (!partyResult.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = {
      status: 200,
      body: { party: { ...partyResult.rows[0], owners: ownerResult.rows } }
    };
    response.locals.auditEvent = {
      eventType: 'PARTY_VIEWED',
      afterState: { party_id: request.params.id }
    };
    next();
  }), middleware.finalize);

  return router;
}

module.exports = { partyRouter };