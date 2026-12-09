'use strict';

const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');
const { run: runIngestion } = require('../jobs/ingest');

const execFileAsync = promisify(execFile);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const READ_ROLES = ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'API_CLIENT', 'COMPLIANCE_VIEWER', 'SUPER_ADMIN'];
const WRITE_ROLES = READ_ROLES.filter((role) => role !== 'COMPLIANCE_VIEWER' && role !== 'API_CLIENT');
const ADMIN_ROLES = ['COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'SUPER_ADMIN'];

function featuresRouter({ middleware }) {
  const router = express.Router();
  const chain = (roles = READ_ROLES) => [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(roles)
  ];

  router.get('/search', ...chain(), asyncHandler(async (request, response, next) => {
    const query = String(request.query.q || '').trim();
    if (query.length < 2) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['q'] });
    const like = `%${query}%`;
    const client = response.locals.dbClient;
    const cases = await client.query(`SELECT id, case_ref AS label, state AS detail, 'CASE' AS type FROM compliance_cases WHERE tenant_id = $1 AND (case_ref ILIKE $2 OR product_description ILIKE $2 OR declared_end_use ILIKE $2) ORDER BY created_at DESC LIMIT 5`, [request.auth.tenant_id, like]);
    const parties = await client.query(`SELECT id, legal_name AS label, country_code AS detail, 'PARTY' AS type FROM parties WHERE tenant_id = $1 AND (legal_name ILIKE $2 OR arabic_name ILIKE $2 OR original_script_name ILIKE $2 OR registration_no ILIKE $2) ORDER BY legal_name LIMIT 5`, [request.auth.tenant_id, like]);
    const documents = await client.query(`SELECT id, original_filename AS label, document_type AS detail, 'DOCUMENT' AS type, case_id FROM case_documents WHERE tenant_id = $1 AND original_filename ILIKE $2 ORDER BY created_at DESC LIMIT 5`, [request.auth.tenant_id, like]);
    const icpDocuments = await client.query(`SELECT id, title AS label, document_type AS detail, 'ICP_DOCUMENT' AS type FROM icp_documents WHERE tenant_id = $1 AND title ILIKE $2 ORDER BY created_at DESC LIMIT 5`, [request.auth.tenant_id, like]);
    response.locals.result = { status: 200, body: { results: [...cases.rows, ...parties.rows, ...documents.rows, ...icpDocuments.rows].slice(0, 20) } };
    response.locals.auditEvent = { eventType: 'GLOBAL_SEARCH_PERFORMED', afterState: { query, result_count: response.locals.result.body.results.length } };
    next();
  }), middleware.finalize);

  router.get('/onboarding', ...chain(), asyncHandler(async (request, response, next) => {
    const result = await response.locals.dbClient.query(`SELECT onboarding_status, onboarding_data, onboarding_completed_at FROM tenants WHERE id = $1`, [request.auth.tenant_id]);
    response.locals.result = { status: 200, body: { onboarding: result.rows[0] || { onboarding_status: 'NOT_STARTED', onboarding_data: {} } } };
    response.locals.auditEvent = { eventType: 'ONBOARDING_VIEWED', afterState: {} };
    next();
  }), middleware.finalize);

  router.post('/onboarding', ...chain(WRITE_ROLES), asyncHandler(async (request, response, next) => {
    const step = Math.max(1, Number.parseInt(request.body?.step || '1', 10));
    const data = request.body?.data && typeof request.body.data === 'object' ? request.body.data : {};
    const client = response.locals.dbClient;
    const current = await client.query(`SELECT onboarding_data FROM tenants WHERE id = $1 FOR UPDATE`, [request.auth.tenant_id]);
    const merged = { ...(current.rows[0]?.onboarding_data || {}), [`step_${step}`]: data };
    const completed = step >= 7;
    const result = await client.query(
      `UPDATE tenants SET onboarding_data = $2::jsonb, onboarding_status = $3, onboarding_completed_at = CASE WHEN $4 THEN now() ELSE onboarding_completed_at END WHERE id = $1 RETURNING onboarding_status, onboarding_data, onboarding_completed_at`,
      [request.auth.tenant_id, JSON.stringify(merged), completed ? 'COMPLETED' : 'IN_PROGRESS', completed]
    );
    response.locals.result = { status: 200, body: { onboarding: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'ONBOARDING_STEP_SAVED', afterState: { step, completed } };
    next();
  }), middleware.finalize);

  router.get('/calendar', ...chain(), asyncHandler(async (request, response, next) => {
    const result = await response.locals.dbClient.query(
      `SELECT e.*, c.case_ref, COALESCE(u.full_name, u.email) AS owner_name FROM compliance_calendar_events e LEFT JOIN compliance_cases c ON c.id = e.case_id AND c.tenant_id = e.tenant_id LEFT JOIN users u ON u.id = e.owner_user_id WHERE e.tenant_id = $1 AND e.due_date BETWEEN COALESCE($2::date, CURRENT_DATE - 30) AND COALESCE($3::date, CURRENT_DATE + 365) ORDER BY e.due_date, e.title`,
      [request.auth.tenant_id, request.query.from || null, request.query.to || null]
    );
    response.locals.result = { status: 200, body: { events: result.rows } };
    response.locals.auditEvent = { eventType: 'COMPLIANCE_CALENDAR_VIEWED', afterState: { count: result.rowCount } };
    next();
  }), middleware.finalize);

  router.post('/calendar', ...chain(WRITE_ROLES), asyncHandler(async (request, response, next) => {
    const { title, event_type: eventType = 'REVIEW', description = null, due_date: dueDate, case_id: caseId = null, owner_user_id: ownerUserId = null } = request.body || {};
    if (!String(title || '').trim() || !/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate || ''))) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['title', 'due_date'] });
    const result = await response.locals.dbClient.query(`INSERT INTO compliance_calendar_events (tenant_id, event_type, title, description, due_date, case_id, owner_user_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [request.auth.tenant_id, eventType, title.trim(), description, dueDate, caseId, ownerUserId, request.auth.user_id]);
    response.locals.result = { status: 201, body: { event: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'COMPLIANCE_CALENDAR_EVENT_CREATED', afterState: { event_id: result.rows[0].id } };
    next();
  }), middleware.finalize);

  router.patch('/calendar/:id', ...chain(WRITE_ROLES), asyncHandler(async (request, response, next) => {
    const result = await response.locals.dbClient.query(`UPDATE compliance_calendar_events SET title = COALESCE($3,title), description = COALESCE($4,description), due_date = COALESCE($5::date,due_date), completed_at = CASE WHEN $6::boolean THEN COALESCE(completed_at, now()) ELSE NULL END WHERE tenant_id = $1 AND id = $2 RETURNING *`, [request.auth.tenant_id, request.params.id, request.body?.title || null, request.body?.description ?? null, request.body?.due_date || null, Boolean(request.body?.completed)]);
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = { status: 200, body: { event: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'COMPLIANCE_CALENDAR_EVENT_UPDATED', afterState: { event_id: request.params.id } };
    next();
  }), middleware.finalize);

  router.get('/calendar.ics', ...chain(), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(`SELECT id, title, description, due_date FROM compliance_calendar_events WHERE tenant_id = $1 ORDER BY due_date`, [request.auth.tenant_id]);
    const escape = (value) => String(value || '').replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\n/g, '\\n');
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Control Desk//Compliance Calendar//EN', ...result.rows.flatMap((event) => [`BEGIN:VEVENT`, `UID:${event.id}@control-desk`, `DTSTART;VALUE=DATE:${String(event.due_date).replaceAll('-', '')}`, `SUMMARY:${escape(event.title)}`, `DESCRIPTION:${escape(event.description)}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
    await response.locals.dbClient.query('COMMIT');
    response.locals.dbClient.release();
    response.locals.dbClient = null;
    response.type('text/calendar').attachment('compliance-calendar.ics').send(`${body}\r\n`);
  }));

  router.get('/documents', ...chain(), asyncHandler(async (request, response, next) => {
    const result = await response.locals.dbClient.query(`SELECT id, case_id, party_id, title, document_type, original_filename, mime_type, size_bytes, status, effective_date, uploaded_by, created_at FROM document_library_items WHERE tenant_id = $1 ORDER BY created_at DESC`, [request.auth.tenant_id]);
    response.locals.result = { status: 200, body: { documents: result.rows } };
    response.locals.auditEvent = { eventType: 'DOCUMENT_LIBRARY_VIEWED', afterState: { count: result.rowCount } };
    next();
  }), middleware.finalize);

  router.post('/documents', ...chain(WRITE_ROLES), upload.single('file'), asyncHandler(async (request, response, next) => {
    if (!request.file || !String(request.body?.title || '').trim()) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['file', 'title'] });
    const id = crypto.randomUUID();
    const result = await response.locals.dbClient.query(`INSERT INTO document_library_items (id, tenant_id, case_id, party_id, title, document_type, original_filename, mime_type, size_bytes, content, file_hash, effective_date, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id, title, document_type, original_filename, size_bytes, created_at`, [id, request.auth.tenant_id, request.body.case_id || null, request.body.party_id || null, request.body.title.trim(), request.body.document_type || 'OTHER', request.file.originalname, request.file.mimetype || 'application/octet-stream', request.file.size, request.file.buffer, crypto.createHash('sha256').update(request.file.buffer).digest('hex'), request.body.effective_date || null, request.auth.user_id]);
    response.locals.result = { status: 201, body: { document: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'DOCUMENT_LIBRARY_DOCUMENT_UPLOADED', afterState: { document_id: id } };
    next();
  }), middleware.finalize);

  router.get('/documents/:id/download', ...chain(), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(`SELECT original_filename, mime_type, content FROM document_library_items WHERE tenant_id = $1 AND id = $2`, [request.auth.tenant_id, request.params.id]);
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const doc = result.rows[0];
    await response.locals.dbClient.query('COMMIT');
    response.locals.dbClient.release();
    response.locals.dbClient = null;
    response.set({ 'Content-Type': doc.mime_type, 'Content-Disposition': `attachment; filename="${String(doc.original_filename).replaceAll('"', '')}"` }).send(doc.content);
  }));

  router.get('/parties/:id/risk-profile', ...chain(), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const party = await client.query(`SELECT id, legal_name, country_code, registration_no, address FROM parties WHERE tenant_id = $1 AND id = $2`, [request.auth.tenant_id, request.params.id]);
    if (!party.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const risk = await client.query(`SELECT * FROM party_risk_profiles WHERE tenant_id = $1 AND party_id = $2`, [request.auth.tenant_id, request.params.id]);
    const watchlist = await client.query(`SELECT * FROM party_watchlist_entries WHERE tenant_id = $1 AND party_id = $2 ORDER BY created_at DESC`, [request.auth.tenant_id, request.params.id]);
    const notes = await client.query(`SELECT n.*, COALESCE(u.full_name,u.email) AS author_name FROM party_due_diligence_notes n LEFT JOIN users u ON u.id=n.created_by WHERE n.tenant_id=$1 AND n.party_id=$2 ORDER BY n.created_at DESC`, [request.auth.tenant_id, request.params.id]);
    const documents = await client.query(`SELECT id, document_type, original_filename, mime_type, size_bytes, uploaded_by, created_at FROM party_documents WHERE tenant_id=$1 AND party_id=$2 ORDER BY created_at DESC`, [request.auth.tenant_id, request.params.id]);
    response.locals.result = { status: 200, body: { party: party.rows[0], risk_profile: risk.rows[0] || null, watchlist: watchlist.rows, notes: notes.rows, documents: documents.rows } };
    response.locals.auditEvent = { eventType: 'PARTY_RISK_PROFILE_VIEWED', afterState: { party_id: request.params.id } };
    next();
  }), middleware.finalize);

  router.put('/parties/:id/risk-profile', ...chain(WRITE_ROLES), asyncHandler(async (request, response, next) => {
    const { risk_level: riskLevel = 'MEDIUM', score = null, rationale = null, next_review_due: nextReviewDue = null } = request.body || {};
    if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(riskLevel)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['risk_level'] });
    const result = await response.locals.dbClient.query(`INSERT INTO party_risk_profiles (tenant_id, party_id, risk_level, score, rationale, reviewed_by, reviewed_at, next_review_due) SELECT $1,$2,$3,$4,$5,$6,now(),$7 WHERE EXISTS (SELECT 1 FROM parties WHERE tenant_id=$1 AND id=$2) ON CONFLICT (tenant_id, party_id) DO UPDATE SET risk_level=EXCLUDED.risk_level, score=EXCLUDED.score, rationale=EXCLUDED.rationale, reviewed_by=EXCLUDED.reviewed_by, reviewed_at=now(), next_review_due=EXCLUDED.next_review_due RETURNING *`, [request.auth.tenant_id, request.params.id, riskLevel, score, rationale, request.auth.user_id, nextReviewDue]);
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = { status: 200, body: { risk_profile: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'PARTY_RISK_PROFILE_UPDATED', afterState: { party_id: request.params.id, risk_level: riskLevel } };
    next();
  }), middleware.finalize);

  router.post('/parties/:id/notes', ...chain(WRITE_ROLES), asyncHandler(async (request, response, next) => {
    if (!String(request.body?.note || '').trim()) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['note'] });
    const result = await response.locals.dbClient.query(`INSERT INTO party_due_diligence_notes (tenant_id, party_id, note, created_by) SELECT $1,$2,$3,$4 WHERE EXISTS (SELECT 1 FROM parties WHERE tenant_id=$1 AND id=$2) RETURNING *`, [request.auth.tenant_id, request.params.id, request.body.note.trim(), request.auth.user_id]);
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = { status: 201, body: { note: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'PARTY_DUE_DILIGENCE_NOTE_CREATED', afterState: { party_id: request.params.id } };
    next();
  }), middleware.finalize);

  router.post('/parties/:id/watchlist', ...chain(WRITE_ROLES), asyncHandler(async (request, response, next) => {
    if (!String(request.body?.list_name || '').trim()) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['list_name'] });
    const result = await response.locals.dbClient.query(`INSERT INTO party_watchlist_entries (tenant_id, party_id, list_name, reference, notes, added_by) SELECT $1,$2,$3,$4,$5,$6 WHERE EXISTS (SELECT 1 FROM parties WHERE tenant_id=$1 AND id=$2) RETURNING *`, [request.auth.tenant_id, request.params.id, request.body.list_name.trim(), request.body.reference || null, request.body.notes || null, request.auth.user_id]);
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = { status: 201, body: { watchlist_entry: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'PARTY_WATCHLIST_ENTRY_CREATED', afterState: { party_id: request.params.id } };
    next();
  }), middleware.finalize);

  router.post('/parties/:id/documents', ...chain(WRITE_ROLES), upload.single('file'), asyncHandler(async (request, response, next) => {
    if (!request.file) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['file'] });
    const result = await response.locals.dbClient.query(`INSERT INTO party_documents (tenant_id, party_id, document_type, original_filename, mime_type, size_bytes, content, uploaded_by) SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE EXISTS (SELECT 1 FROM parties WHERE tenant_id=$1 AND id=$2) RETURNING id, party_id, document_type, original_filename, size_bytes, created_at`, [request.auth.tenant_id, request.params.id, request.body.document_type || 'OTHER', request.file.originalname, request.file.mimetype || 'application/octet-stream', request.file.size, request.file.buffer, request.auth.user_id]);
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.result = { status: 201, body: { document: result.rows[0] } };
    response.locals.auditEvent = { eventType: 'PARTY_DOCUMENT_UPLOADED', afterState: { party_id: request.params.id, document_id: result.rows[0].id } };
    next();
  }), middleware.finalize);

  router.get('/parties/:partyId/documents/:id/download', ...chain(), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT original_filename, mime_type, content
         FROM party_documents
        WHERE tenant_id = $1 AND party_id = $2 AND id = $3`,
      [request.auth.tenant_id, request.params.partyId, request.params.id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const document = result.rows[0];
    await response.locals.dbClient.query('COMMIT');
    response.locals.dbClient.release();
    response.locals.dbClient = null;
    response.set({
      'Content-Type': document.mime_type,
      'Content-Disposition': `attachment; filename="${String(document.original_filename).replaceAll('"', '')}"`
    }).send(document.content);
  }));

  router.post('/parties/import', ...chain(WRITE_ROLES), upload.single('file'), asyncHandler(async (request, response, next) => {
    if (!request.file) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['file'] });
    const text = request.file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const [headerLine, ...lines] = text.split(/\r?\n/).filter(Boolean);
    const headers = headerLine.split(',').map((header) => header.trim().toLowerCase());
    const nameIndex = headers.indexOf('legal_name');
    if (nameIndex < 0) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['legal_name'] });
    const client = response.locals.dbClient;
    let imported = 0;
    for (const line of lines) {
      const values = line.split(',').map((value) => value.trim().replace(/^"|"$/g, ''));
      if (!values[nameIndex]) continue;
      await client.query(`INSERT INTO parties (id, tenant_id, legal_name, country_code, registration_no, address) VALUES ($1,$2,$3,$4,$5,$6)`, [crypto.randomUUID(), request.auth.tenant_id, values[nameIndex], values[headers.indexOf('country_code')] || null, values[headers.indexOf('registration_no')] || null, values[headers.indexOf('address')] || null]);
      imported += 1;
    }
    response.locals.result = { status: 201, body: { imported } };
    response.locals.auditEvent = { eventType: 'PARTIES_IMPORTED', afterState: { imported } };
    next();
  }), middleware.finalize);

  router.post('/ofac/refresh', ...chain(ADMIN_ROLES), asyncHandler(async (request, response, next) => {
    const results = await runIngestion({ sourceCode: 'OFAC_SDN' });
    response.locals.result = { status: 202, body: { results } };
    response.locals.auditEvent = { eventType: 'OFAC_SDN_REFRESH_REQUESTED', afterState: { results } };
    next();
  }), middleware.finalize);

  router.get('/ofac/status', ...chain(ADMIN_ROLES), asyncHandler(async (request, response, next) => {
    const result = await response.locals.dbClient.query(`SELECT lv.id, lv.source_code, lv.fetched_at, lv.published_at, lv.content_hash, lv.entry_count, lv.added_count, lv.removed_count, lv.changed_count, lv.status FROM list_versions lv WHERE lv.source_code = 'OFAC_SDN' ORDER BY lv.fetched_at DESC LIMIT 10`);
    response.locals.result = { status: 200, body: { versions: result.rows } };
    response.locals.auditEvent = { eventType: 'OFAC_SDN_STATUS_VIEWED', afterState: { count: result.rowCount } };
    next();
  }), middleware.finalize);

  return router;
}

module.exports = { featuresRouter };