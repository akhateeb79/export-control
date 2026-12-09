'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');

const READ_ROLES = ['COMPLIANCE_ADMIN', 'COMPLIANCE_OFFICER'];
const ADMIN_ROLES = ['COMPLIANCE_ADMIN'];
const PROGRAMME_STATUSES = ['DRAFT', 'ACTIVE', 'UNDER_REVIEW', 'SUSPENDED'];
const STAFF_ROLES = ['CECO', 'DEPUTY_CECO', 'EXPORT_CONTROL_OFFICER', 'SALES_NOTIFIED', 'SHIPPING_NOTIFIED', 'PROJECT_MANAGER'];
const TRAINING_TYPES = ['INDUCTION', 'ANNUAL', 'REGULATORY_UPDATE', 'EXTERNAL', 'BAFA_EVENT'];
const DOCUMENT_TYPES = ['PROCESS_MANUAL', 'ORG_CHART', 'COMMITMENT_LETTER', 'RISK_METHODOLOGY', 'TRAINING_CERT', 'POLICY', 'ICP_AUDIT_REPORT', 'REGULATORY_SUBMISSION', 'OTHER'];
const AUDIT_TYPES = ['PROCESS_RELATED', 'SYSTEM_RELATED'];
const AUDIT_RESULTS = ['SATISFACTORY', 'MINOR_ISSUES', 'MAJOR_ISSUES', 'UNSATISFACTORY'];
const ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED'];
const ACTION_SEVERITIES = ['MINOR', 'MAJOR', 'CRITICAL'];
const WHISTLEBLOWER_CATEGORIES = ['SANCTIONS_CONCERN', 'CLASSIFICATION_CONCERN', 'PROCEDURE_VIOLATION', 'STAFF_CONDUCT', 'OTHER'];

function text(value, fallback = '') {
  return value == null ? fallback : String(value).trim();
}

function optionalText(value) {
  const result = text(value);
  return result || null;
}

function assertEnum(value, values, field) {
  const normalized = text(value).toUpperCase();
  if (!values.includes(normalized)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  return normalized;
}

function assertDate(value, field, { required = false } = {}) {
  const normalized = optionalText(value);
  if (!normalized) {
    if (required) throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(Date.parse(`${normalized}T00:00:00Z`))) {
    throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  }
  return normalized;
}

function assertUuid(value, field, { required = true } = {}) {
  const normalized = optionalText(value);
  if (!normalized && !required) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized)) {
    throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  }
  return normalized;
}

function boolOrNull(value, field) {
  if (value == null) return null;
  if (typeof value !== 'boolean') throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  return value;
}

async function tenantUser(client, tenantId, userId, field = 'user_id') {
  if (!userId) return null;
  const result = await client.query(
    `SELECT id, email, role, COALESCE(NULLIF(to_jsonb(users)->>'display_name', ''), email) AS display_name
       FROM users
      WHERE id = $1 AND tenant_id = $2`,
    [userId, tenantId]
  );
  if (!result.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  return result.rows[0];
}

async function fetchProgramme(client, tenantId) {
  const result = await client.query(
    `SELECT p.*,
            d.id AS commitment_document_id, d.title AS commitment_document_title,
            d.version AS commitment_document_version, d.effective_date AS commitment_document_effective_date
       FROM icp_programme p
       LEFT JOIN icp_documents d ON d.id = p.management_commitment_doc_id
      WHERE p.tenant_id = $1`,
    [tenantId]
  );
  return result.rows[0] || null;
}

async function fetchStaff(client, tenantId, staffId = null) {
  const params = [tenantId];
  let filter = '';
  if (staffId) {
    params.push(staffId);
    filter = ' AND s.id = $2';
  }
  const result = await client.query(
    `SELECT s.*,
            COALESCE(latest.training_count, 0)::int AS training_count,
            latest.last_training_date, latest.next_expiry_date,
            latest.last_training_type, latest.last_training_topic
       FROM icp_staff_records s
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS training_count,
                max(completed_date) AS last_training_date,
                min(expiry_date) FILTER (WHERE expiry_date >= CURRENT_DATE) AS next_expiry_date,
                (array_agg(training_type ORDER BY completed_date DESC, id DESC))[1] AS last_training_type,
                (array_agg(topic ORDER BY completed_date DESC, id DESC))[1] AS last_training_topic
           FROM icp_training_records
          WHERE tenant_id = s.tenant_id AND staff_record_id = s.id
       ) latest ON TRUE
      WHERE s.tenant_id = $1${filter}
      ORDER BY s.is_active DESC, s.full_name`,
    params
  );
  return staffId ? result.rows[0] || null : result.rows;
}

async function calculateHealth(client, tenantId) {
  const programme = await fetchProgramme(client, tenantId);
  const risk = await client.query(
    `SELECT * FROM icp_risk_profiles
      WHERE tenant_id = $1
      ORDER BY profile_version DESC, created_at DESC
      LIMIT 1`,
    [tenantId]
  );
  const staff = await client.query(
    `SELECT id, role_in_icp, qualification_verified, is_active
       FROM icp_staff_records
      WHERE tenant_id = $1`,
    [tenantId]
  );
  const activeStaff = staff.rows.filter((row) => row.is_active);
  const documents = await client.query(
    `SELECT id, document_type, status, effective_date, version, title, created_at, file_path
       FROM icp_documents
      WHERE tenant_id = $1
      ORDER BY created_at DESC, version DESC`,
    [tenantId]
  );
  const currentDocument = (type) => documents.rows.find((document) => document.document_type === type && document.status === 'CURRENT');
  const auditEvents = await client.query(
    `SELECT EXISTS (SELECT 1 FROM audit_events WHERE tenant_id = $1) AS has_audit_events`,
    [tenantId]
  );
  const recentTraining = await client.query(
    `SELECT DISTINCT staff_record_id
       FROM icp_training_records
      WHERE tenant_id = $1 AND completed_date >= (CURRENT_DATE - INTERVAL '12 months')`,
    [tenantId]
  );
  const recentAudit = await client.query(
    `SELECT id, next_audit_due
       FROM icp_audit_logs
      WHERE tenant_id = $1 AND conducted_date >= (CURRENT_DATE - INTERVAL '3 years')
      ORDER BY conducted_date DESC, created_at DESC
      LIMIT 1`,
    [tenantId]
  );
  const latestAudit = await client.query(
    `SELECT next_audit_due
       FROM icp_audit_logs
      WHERE tenant_id = $1
      ORDER BY conducted_date DESC, created_at DESC
      LIMIT 1`,
    [tenantId]
  );
  const actions = await client.query(
    `SELECT count(*)::int AS count
       FROM icp_corrective_actions
      WHERE tenant_id = $1 AND status IN ('OPEN', 'IN_PROGRESS')`,
    [tenantId]
  );
  const expiringTraining = await client.query(
    `SELECT t.id, t.staff_record_id, s.full_name, s.role_in_icp, t.training_type,
            t.topic, t.expiry_date,
            (t.expiry_date - CURRENT_DATE)::int AS days_remaining
       FROM icp_training_records t
       JOIN icp_staff_records s ON s.id = t.staff_record_id AND s.tenant_id = t.tenant_id
      WHERE t.tenant_id = $1
        AND t.expiry_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '90 days')::date
      ORDER BY t.expiry_date, s.full_name`,
    [tenantId]
  );

  // BAFA compliance enhancements
  const ittPolicyResult = await client.query(
    `SELECT policy_documented, last_reviewed FROM icp_itt_policy WHERE tenant_id = $1 LIMIT 1`,
    [tenantId]
  );
  const activeLicencesResult = await client.query(
    `SELECT count(*)::int AS c FROM export_licences WHERE tenant_id = $1 AND status = 'ACTIVE'`,
    [tenantId]
  );
  const ittPolicy = ittPolicyResult.rows[0] || null;
  const hasActiveLicences = (activeLicencesResult.rows[0]?.c || 0) > 0;

  // Bilingual criterion metadata from migration 059
  const metadataResult = await client.query(
    `SELECT criterion_number, title_en, title_ar, gap_en, gap_ar,
            remedy_action_en, remedy_action_ar, ceco_exposure_en, ceco_exposure_ar
       FROM icp_criteria_metadata
      WHERE tenant_id = $1`,
    [tenantId]
  ).catch(() => ({ rows: [] })); // graceful if migration not yet applied
  const metaMap = {};
  for (const row of metadataResult.rows) metaMap[String(row.criterion_number)] = row;

  const criteria = {};
  const programmeActive = programme?.programme_status === 'ACTIVE';
  criteria['1'] = {
    score: programmeActive && programme.management_commitment_date ? 100 : programme ? 40 : 0,
    label: 'Management commitment',
    gap: programmeActive && programme.management_commitment_date ? null : programme ? 'Activate the programme and record the management commitment date' : 'Create the ICP programme and record management commitment'
  };

  const riskProfile = risk.rows[0];
  const riskCurrent = riskProfile && riskProfile.reviewed_at
    && new Date(riskProfile.reviewed_at).getTime() >= Date.now() - (365 * 24 * 60 * 60 * 1000);
  criteria['2'] = {
    score: riskCurrent && riskProfile.approved_by_ceco ? 100 : riskProfile ? 40 : 0,
    label: 'Risk analysis',
    gap: riskCurrent && riskProfile.approved_by_ceco ? null : riskProfile ? 'Review the risk profile within 12 months and obtain CECO approval' : 'Create and review an ICP risk profile'
  };

  const deputyExists = activeStaff.some((row) => row.role_in_icp === 'DEPUTY_CECO');
  const orgChart = currentDocument('ORG_CHART');
  const c3Parts = [Boolean(programme?.ceco_user_id), deputyExists, Boolean(orgChart)].filter(Boolean).length;
  criteria['3'] = {
    score: Math.round((c3Parts / 3) * 100),
    label: 'Org structure',
    gap: c3Parts === 3 ? null : 'Designate a CECO, deputy CECO, and maintain a current organisation chart'
  };

  const qualifiedCount = activeStaff.filter((row) => row.qualification_verified).length;
  const c4Score = activeStaff.length ? Math.round((qualifiedCount / activeStaff.length) * 100) : 0;
  criteria['4'] = {
    score: c4Score,
    label: 'Human resources',
    gap: c4Score === 100 && activeStaff.length ? null : 'Add active ICP staff and verify each qualification'
  };

  const processManual = currentDocument('PROCESS_MANUAL');
  const processManualCurrent = processManual?.effective_date
    && new Date(processManual.effective_date).getTime() >= Date.now() - (365 * 24 * 60 * 60 * 1000);
  const baseScore5 = processManualCurrent ? 80 : processManual ? 40 : 0;
  const ittBonus = ittPolicy?.policy_documented ? 20 : 0;
  criteria['5'] = {
    score: Math.min(100, baseScore5 + ittBonus),
    label: 'Workflow management',
    itt_policy_documented: Boolean(ittPolicy?.policy_documented),
    gap: (baseScore5 + ittBonus) >= 100 ? null :
      !processManual ? 'Upload a current process manual and document an ITT policy' :
      !processManualCurrent ? 'Update the process manual effective date within the last 12 months' :
      !ittPolicy?.policy_documented ? 'Document the ITT policy to reach full score' : null
  };

  const regulatorySubmission = currentDocument('REGULATORY_SUBMISSION');
  const hasAuditEvents = Boolean(auditEvents.rows[0]?.has_audit_events);
  const baseScore6 = hasAuditEvents && regulatorySubmission ? 80 : hasAuditEvents ? 50 : 0;
  const licenceBonus = hasActiveLicences ? 25 : 0;
  criteria['6'] = {
    score: Math.min(100, baseScore6 + licenceBonus),
    label: 'Record keeping',
    active_licences_monitored: hasActiveLicences,
    gap: (baseScore6 + licenceBonus) >= 100 ? null :
      !hasAuditEvents ? 'Maintain audit evidence and upload a regulatory submission record' :
      !hasActiveLicences ? 'Record and monitor export licences in the licence register' : null
  };

  const trainedStaffCount = activeStaff.filter((member) => recentTraining.rows.some((training) => training.staff_record_id === member.id)).length;
  const c7Score = activeStaff.length ? Math.round((trainedStaffCount / activeStaff.length) * 100) : 0;
  criteria['7'] = {
    score: c7Score,
    label: 'Staff training',
    gap: c7Score === 100 && activeStaff.length ? null : 'Record current training for every active ICP staff member'
  };

  const auditInWindow = Boolean(recentAudit.rows[0]);
  criteria['8'] = {
    score: programmeActive && auditInWindow ? 100 : auditInWindow ? 50 : 0,
    label: 'ICP audit',
    gap: programmeActive && auditInWindow ? null : 'Conduct an ICP audit within three years and keep the programme active'
  };

  criteria['9'] = { score: 60, label: 'Physical security', gap: 'Auth hardening in progress' };

  // Merge bilingual metadata from icp_criteria_metadata (migration 059)
  for (const [num, meta] of Object.entries(metaMap)) {
    if (criteria[num]) {
      criteria[num].title_en        = meta.title_en        || criteria[num].label;
      criteria[num].title_ar        = meta.title_ar        || null;
      criteria[num].gap_en          = meta.gap_en          || criteria[num].gap || null;
      criteria[num].gap_ar          = meta.gap_ar          || null;
      criteria[num].remedy_action_en = meta.remedy_action_en || null;
      criteria[num].remedy_action_ar = meta.remedy_action_ar || null;
      criteria[num].ceco_exposure_en = meta.ceco_exposure_en || null;
      criteria[num].ceco_exposure_ar = meta.ceco_exposure_ar || null;
    }
  }

  const overallHealth = Math.round(Object.values(criteria).reduce((sum, criterion) => sum + criterion.score, 0) / 9);

  return {
    criteria,
    overall_health: overallHealth,
    programme_status: programme?.programme_status || null,
    ceco_name: programme?.ceco_name || null,
    next_audit_due: latestAudit.rows[0]?.next_audit_due || programme?.next_review_due || null,
    open_corrective_actions: actions.rows[0]?.count || 0,
    expiring_training: expiringTraining.rows
  };
}

function icpRouter({ middleware, pool }) {
  const router = express.Router();
  const setRoleContext = asyncHandler(async (request, response, next) => {
    await response.locals.dbClient.query(`SELECT set_config('app.user_role', $1, true)`, [request.auth.role]);
    next();
  });
  const chain = (roles) => [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.requireRoles(roles),
    middleware.openTransaction,
    setRoleContext
  ];

  async function complete(request, response, body, status, eventType, afterState = {}) {
    const client = response.locals.dbClient;
    try {
      await writeAudit(client, {
        tenantId: request.auth.tenant_id,
        actorType: 'USER',
        actorId: request.auth.user_id,
        eventType,
        afterState
      });
      await client.query('COMMIT');
      client.release();
      response.locals.dbClient = null;
      response.status(status).json({ ...body, request_id: response.locals.requestId });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
      response.locals.dbClient = null;
      throw error;
    }
  }

  router.get('/users', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT id, email, role,
              COALESCE(NULLIF(to_jsonb(users)->>'display_name', ''), email) AS display_name
         FROM users
        WHERE tenant_id = $1 AND role <> 'SUPER_ADMIN'
        ORDER BY display_name, email`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { users: result.rows }, 200, 'ICP_USERS_VIEWED', { count: result.rowCount });
  }));

  router.get('/audit-findings', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT id, finding_type, severity, affected_count, affected_case_refs,
              recommendation, detail, agent_version_id, created_at,
              resolved_at, resolved_by, resolution_notes
         FROM icp_audit_agent_findings
        WHERE tenant_id = $1
        ORDER BY resolved_at NULLS FIRST, created_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { findings: result.rows }, 200, 'ICP_AUDIT_FINDINGS_VIEWED', { count: result.rowCount });
  }));

  router.patch('/audit-findings/:id', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const findingId = assertUuid(request.params.id, 'id');
    const notes = optionalText(request.body?.resolution_notes);
    const result = await response.locals.dbClient.query(
      `UPDATE icp_audit_agent_findings
          SET resolved_at = now(), resolved_by = $2, resolution_notes = $3
        WHERE id = $1 AND tenant_id = $4
        RETURNING id, finding_type, severity, affected_count, affected_case_refs,
                  recommendation, detail, agent_version_id, created_at,
                  resolved_at, resolved_by, resolution_notes`,
      [findingId, request.auth.user_id, notes, request.auth.tenant_id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { finding: result.rows[0] }, 200, 'ICP_AUDIT_FINDING_RESOLVED', {
      finding_id: findingId
    });
  }));

  router.get('/programme', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const programme = await fetchProgramme(response.locals.dbClient, request.auth.tenant_id);
    await complete(request, response, { programme }, 200, 'ICP_PROGRAMME_VIEWED', { exists: Boolean(programme) });
  }));

  router.patch('/programme', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const client = response.locals.dbClient;
    const current = await fetchProgramme(client, request.auth.tenant_id);
    const cecoUserId = body.ceco_user_id === undefined ? current?.ceco_user_id || null : assertUuid(body.ceco_user_id, 'ceco_user_id', { required: false });
    const ceco = await tenantUser(client, request.auth.tenant_id, cecoUserId, 'ceco_user_id');
    const status = body.programme_status === undefined ? current?.programme_status || 'DRAFT' : assertEnum(body.programme_status, PROGRAMME_STATUSES, 'programme_status');
    const values = [
      request.auth.tenant_id,
      cecoUserId,
      optionalText(body.ceco_name) || ceco?.display_name || current?.ceco_name || null,
      optionalText(body.ceco_title) || current?.ceco_title || null,
      optionalText(body.ceco_email) || ceco?.email || current?.ceco_email || null,
      body.appointment_date === undefined ? current?.appointment_date || null : assertDate(body.appointment_date, 'appointment_date'),
      optionalText(body.bafa_form_reference) || current?.bafa_form_reference || null,
      body.management_commitment_date === undefined ? current?.management_commitment_date || null : assertDate(body.management_commitment_date, 'management_commitment_date'),
      body.management_commitment_doc_id === undefined ? current?.management_commitment_doc_id || null : assertUuid(body.management_commitment_doc_id, 'management_commitment_doc_id', { required: false }),
      body.notes === undefined ? current?.notes || null : optionalText(body.notes),
      status,
      body.last_reviewed_at === undefined ? current?.last_reviewed_at || null : body.last_reviewed_at,
      body.next_review_due === undefined ? current?.next_review_due || null : assertDate(body.next_review_due, 'next_review_due')
    ];
    let result;
    if (current) {
      result = await client.query(
        `UPDATE icp_programme
            SET ceco_user_id = $2, ceco_name = $3, ceco_title = $4, ceco_email = $5,
                appointment_date = $6, bafa_form_reference = $7, management_commitment_date = $8,
                management_commitment_doc_id = $9, notes = $10, programme_status = $11,
                last_reviewed_at = $12, next_review_due = $13, updated_at = now()
          WHERE tenant_id = $1
          RETURNING *`,
        values
      );
    } else {
      result = await client.query(
        `INSERT INTO icp_programme (
           tenant_id, ceco_user_id, ceco_name, ceco_title, ceco_email, appointment_date,
           bafa_form_reference, management_commitment_date, management_commitment_doc_id,
           notes, programme_status, last_reviewed_at, next_review_due
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        values
      );
    }
    await complete(request, response, { programme: result.rows[0] }, current ? 200 : 201, 'ICP_PROGRAMME_UPDATED', { programme_status: status });
  }));

  router.get('/health', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const health = await calculateHealth(response.locals.dbClient, request.auth.tenant_id);
    await complete(request, response, health, 200, 'ICP_HEALTH_VIEWED', { overall_health: health.overall_health });
  }));

  router.get('/staff', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const staff = await fetchStaff(response.locals.dbClient, request.auth.tenant_id);
    await complete(request, response, { staff }, 200, 'ICP_STAFF_VIEWED', { count: staff.length });
  }));

  router.post('/staff', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const fullName = text(body.full_name);
    if (!fullName) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['full_name'] });
    const role = assertEnum(body.role_in_icp, STAFF_ROLES, 'role_in_icp');
    const client = response.locals.dbClient;
    const user = await tenantUser(client, request.auth.tenant_id, assertUuid(body.user_id, 'user_id', { required: false }));
    const deputy = await tenantUser(client, request.auth.tenant_id, assertUuid(body.deputises_for, 'deputises_for', { required: false }), 'deputises_for');
    const result = await client.query(
      `INSERT INTO icp_staff_records (
         tenant_id, user_id, full_name, title, email, role_in_icp, appointed_date, deputises_for
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        request.auth.tenant_id, user?.id || null, fullName, optionalText(body.title),
        optionalText(body.email) || user?.email || null, role,
        assertDate(body.appointed_date, 'appointed_date'), deputy?.id || null
      ]
    );
    await complete(request, response, { staff: result.rows[0] }, 201, 'ICP_STAFF_CREATED', { staff_id: result.rows[0].id });
  }));

  router.patch('/staff/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const staffId = assertUuid(request.params.id, 'id');
    const client = response.locals.dbClient;
    const before = await fetchStaff(client, request.auth.tenant_id, staffId);
    if (!before) throw new ApiError(404, 'NOT_FOUND');
    const body = request.body || {};
    const user = body.user_id === undefined ? null : await tenantUser(client, request.auth.tenant_id, assertUuid(body.user_id, 'user_id', { required: false }));
    const deputy = body.deputises_for === undefined ? null : await tenantUser(client, request.auth.tenant_id, assertUuid(body.deputises_for, 'deputises_for', { required: false }), 'deputises_for');
    const qualification = boolOrNull(body.qualification_verified, 'qualification_verified');
    const reliability = boolOrNull(body.reliability_confirmed, 'reliability_confirmed');
    const result = await client.query(
      `UPDATE icp_staff_records
          SET user_id = CASE WHEN $3::boolean THEN $4 ELSE user_id END,
              full_name = COALESCE($5, full_name),
              title = CASE WHEN $6::boolean THEN $7 ELSE title END,
              email = CASE WHEN $8::boolean THEN $9 ELSE email END,
              role_in_icp = COALESCE($10, role_in_icp),
              qualification_verified = COALESCE($11::boolean, qualification_verified),
              reliability_confirmed = COALESCE($12::boolean, reliability_confirmed),
              reliability_confirmed_by = CASE WHEN $12::boolean IS TRUE THEN $2 WHEN $12::boolean IS FALSE THEN NULL ELSE reliability_confirmed_by END,
              reliability_confirmed_at = CASE WHEN $12::boolean IS TRUE THEN now() WHEN $12::boolean IS FALSE THEN NULL ELSE reliability_confirmed_at END,
              appointed_date = CASE WHEN $13::boolean THEN $14 ELSE appointed_date END,
              deputises_for = CASE WHEN $15::boolean THEN $16 ELSE deputises_for END,
              is_active = COALESCE($17::boolean, is_active)
        WHERE id = $1 AND tenant_id = $18
        RETURNING *`,
      [
        staffId, request.auth.user_id, body.user_id !== undefined, user?.id || null,
        optionalText(body.full_name), body.title !== undefined, optionalText(body.title),
        body.email !== undefined, optionalText(body.email), body.role_in_icp === undefined ? null : assertEnum(body.role_in_icp, STAFF_ROLES, 'role_in_icp'),
        qualification, reliability, body.appointed_date !== undefined, assertDate(body.appointed_date, 'appointed_date'),
        body.deputises_for !== undefined, deputy?.id || null, boolOrNull(body.is_active, 'is_active'), request.auth.tenant_id
      ]
    );
    await complete(request, response, { staff: result.rows[0] }, 200, 'ICP_STAFF_UPDATED', { staff_id: staffId, before: before.status, after: result.rows[0].is_active ? 'ACTIVE' : 'INACTIVE' });
  }));

  router.get('/training', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const staffId = request.query.staff_id ? assertUuid(request.query.staff_id, 'staff_id') : null;
    const params = [request.auth.tenant_id];
    let filter = '';
    if (staffId) {
      params.push(staffId);
      filter = ' AND t.staff_record_id = $2';
    }
    const result = await response.locals.dbClient.query(
      `SELECT t.*, s.full_name, s.role_in_icp
         FROM icp_training_records t
         JOIN icp_staff_records s ON s.id = t.staff_record_id AND s.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1${filter}
        ORDER BY t.completed_date DESC, t.created_at DESC`,
      params
    );
    await complete(request, response, { training: result.rows }, 200, 'ICP_TRAINING_VIEWED', { count: result.rowCount });
  }));

  router.post('/training', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const client = response.locals.dbClient;
    const staffId = assertUuid(body.staff_record_id, 'staff_record_id');
    const staff = await fetchStaff(client, request.auth.tenant_id, staffId);
    if (!staff) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['staff_record_id'] });
    const topic = text(body.topic);
    if (!topic) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['topic'] });
    const result = await client.query(
      `INSERT INTO icp_training_records (
         tenant_id, staff_record_id, training_type, topic, provider, completed_date,
         certificate_stored, certificate_doc_id, expiry_date, recorded_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        request.auth.tenant_id, staffId, assertEnum(body.training_type, TRAINING_TYPES, 'training_type'),
        topic, optionalText(body.provider), assertDate(body.completed_date, 'completed_date', { required: true }),
        body.certificate_stored === undefined ? false : Boolean(body.certificate_stored),
        assertUuid(body.certificate_doc_id, 'certificate_doc_id', { required: false }),
        assertDate(body.expiry_date, 'expiry_date'), request.auth.user_id
      ]
    );
    await complete(request, response, { training: result.rows[0] }, 201, 'ICP_TRAINING_CREATED', { training_id: result.rows[0].id });
  }));

  router.patch('/training/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const trainingId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const result = await response.locals.dbClient.query(
      `UPDATE icp_training_records
          SET training_type = COALESCE($3, training_type),
              topic = COALESCE($4, topic),
              provider = CASE WHEN $5::boolean THEN $6 ELSE provider END,
              completed_date = COALESCE($7, completed_date),
              certificate_stored = COALESCE($8::boolean, certificate_stored),
              certificate_doc_id = CASE WHEN $9::boolean THEN $10 ELSE certificate_doc_id END,
              expiry_date = CASE WHEN $11::boolean THEN $12 ELSE expiry_date END
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [
        trainingId, request.auth.tenant_id,
        body.training_type === undefined ? null : assertEnum(body.training_type, TRAINING_TYPES, 'training_type'),
        body.topic === undefined ? null : text(body.topic), body.provider !== undefined, optionalText(body.provider),
        body.completed_date === undefined ? null : assertDate(body.completed_date, 'completed_date'),
        boolOrNull(body.certificate_stored, 'certificate_stored'),
        body.certificate_doc_id !== undefined, assertUuid(body.certificate_doc_id, 'certificate_doc_id', { required: false }),
        body.expiry_date !== undefined, assertDate(body.expiry_date, 'expiry_date')
      ]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { training: result.rows[0] }, 200, 'ICP_TRAINING_UPDATED', { training_id: trainingId });
  }));

  router.get('/documents', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT * FROM icp_documents WHERE tenant_id = $1 ORDER BY created_at DESC, version DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { documents: result.rows }, 200, 'ICP_DOCUMENTS_VIEWED', { count: result.rowCount });
  }));

  router.post('/documents', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const client = response.locals.dbClient;
    const type = assertEnum(body.document_type, DOCUMENT_TYPES, 'document_type');
    const title = text(body.title);
    if (!title) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['title'] });
    const documentId = crypto.randomUUID();
    const versionResult = await client.query(
      `SELECT COALESCE(max(version), 0)::int + 1 AS next_version
         FROM icp_documents
        WHERE tenant_id = $1 AND document_type = $2`,
      [request.auth.tenant_id, type]
    );
    const status = body.status === undefined ? 'CURRENT' : assertEnum(body.status, ['CURRENT', 'SUPERSEDED', 'DRAFT'], 'status');
    const result = await client.query(
      `INSERT INTO icp_documents (
         id, tenant_id, document_type, version, status, title, file_path,
         file_size_bytes, uploaded_by, effective_date
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        documentId, request.auth.tenant_id, type, body.version || versionResult.rows[0].next_version,
        status, title, optionalText(body.file_path), body.file_size_bytes == null ? null : Number(body.file_size_bytes),
        request.auth.user_id, assertDate(body.effective_date, 'effective_date')
      ]
    );
    if (status === 'CURRENT') {
      await client.query(
        `UPDATE icp_documents
            SET status = 'SUPERSEDED', superseded_date = CURRENT_DATE, superseded_by_doc_id = $3
          WHERE tenant_id = $1 AND document_type = $2 AND id <> $3 AND status = 'CURRENT'`,
        [request.auth.tenant_id, type, documentId]
      );
    }
    if (type === 'COMMITMENT_LETTER' && status === 'CURRENT') {
      await client.query(
        `UPDATE icp_programme
            SET management_commitment_doc_id = $2, updated_at = now()
          WHERE tenant_id = $1`,
        [request.auth.tenant_id, documentId]
      );
    }
    await complete(request, response, { document: result.rows[0] }, 201, 'ICP_DOCUMENT_CREATED', { document_id: documentId, document_type: type });
  }));

  router.patch('/documents/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const documentId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const client = response.locals.dbClient;
    const status = body.status === undefined ? null : assertEnum(body.status, ['CURRENT', 'SUPERSEDED', 'DRAFT'], 'status');
    const result = await client.query(
      `UPDATE icp_documents
          SET title = COALESCE($3, title),
              file_path = CASE WHEN $4::boolean THEN $5 ELSE file_path END,
              effective_date = CASE WHEN $6::boolean THEN $7 ELSE effective_date END,
              status = COALESCE($8, status)
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [documentId, request.auth.tenant_id, optionalText(body.title), body.file_path !== undefined, optionalText(body.file_path), body.effective_date !== undefined, assertDate(body.effective_date, 'effective_date'), status]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    if (status === 'CURRENT') {
      await client.query(
        `UPDATE icp_documents
            SET status = 'SUPERSEDED', superseded_date = CURRENT_DATE, superseded_by_doc_id = $3
          WHERE tenant_id = $1 AND document_type = $2 AND id <> $3 AND status = 'CURRENT'`,
        [request.auth.tenant_id, result.rows[0].document_type, documentId]
      );
    }
    await complete(request, response, { document: result.rows[0] }, 200, 'ICP_DOCUMENT_UPDATED', { document_id: documentId });
  }));

  router.get('/risk-profiles', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT * FROM icp_risk_profiles WHERE tenant_id = $1 ORDER BY profile_version DESC, created_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { risk_profiles: result.rows }, 200, 'ICP_RISK_PROFILES_VIEWED', { count: result.rowCount });
  }));

  router.post('/risk-profiles', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const client = response.locals.dbClient;
    const latest = await client.query(
      `SELECT COALESCE(max(profile_version), 0)::int AS version FROM icp_risk_profiles WHERE tenant_id = $1`,
      [request.auth.tenant_id]
    );
    const result = await client.query(
      `INSERT INTO icp_risk_profiles (
         tenant_id, profile_version, business_activity_type, product_range_risk,
         customer_geography_risk, regulatory_exposure_score, risk_methodology_doc_id,
         reviewed_by, reviewed_at, next_review_due, approved_by_ceco, approved_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        request.auth.tenant_id, latest.rows[0].version + 1, optionalText(body.business_activity_type),
        body.product_range_risk == null ? null : assertEnum(body.product_range_risk, ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], 'product_range_risk'),
        body.customer_geography_risk == null ? null : assertEnum(body.customer_geography_risk, ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], 'customer_geography_risk'),
        body.regulatory_exposure_score == null ? null : Math.max(0, Math.min(100, Number(body.regulatory_exposure_score))),
        assertUuid(body.risk_methodology_doc_id, 'risk_methodology_doc_id', { required: false }),
        body.approved_by_ceco === true ? request.auth.user_id : null,
        body.approved_by_ceco === true ? new Date() : null,
        assertDate(body.next_review_due, 'next_review_due'),
        body.approved_by_ceco === true, body.approved_by_ceco === true ? new Date() : null
      ]
    );
    await complete(request, response, { risk_profile: result.rows[0] }, 201, 'ICP_RISK_PROFILE_CREATED', { risk_profile_id: result.rows[0].id });
  }));

  router.patch('/risk-profiles/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const profileId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const approve = body.approved_by_ceco === true;
    const result = await response.locals.dbClient.query(
      `UPDATE icp_risk_profiles
          SET business_activity_type = COALESCE($3, business_activity_type),
              product_range_risk = COALESCE($4, product_range_risk),
              customer_geography_risk = COALESCE($5, customer_geography_risk),
              regulatory_exposure_score = COALESCE($6, regulatory_exposure_score),
              risk_methodology_doc_id = COALESCE($7, risk_methodology_doc_id),
              next_review_due = COALESCE($8, next_review_due),
              approved_by_ceco = CASE WHEN $9::boolean THEN TRUE ELSE approved_by_ceco END,
              reviewed_by = CASE WHEN ($9::boolean OR $10::boolean) THEN $2 ELSE reviewed_by END,
              reviewed_at = CASE WHEN ($9::boolean OR $10::boolean) THEN now() ELSE reviewed_at END
        WHERE id = $1 AND tenant_id = $11
        RETURNING *`,
      [
        profileId, request.auth.user_id, optionalText(body.business_activity_type),
        body.product_range_risk == null ? null : assertEnum(body.product_range_risk, ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], 'product_range_risk'),
        body.customer_geography_risk == null ? null : assertEnum(body.customer_geography_risk, ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], 'customer_geography_risk'),
        body.regulatory_exposure_score == null ? null : Math.max(0, Math.min(100, Number(body.regulatory_exposure_score))),
        assertUuid(body.risk_methodology_doc_id, 'risk_methodology_doc_id', { required: false }),
        assertDate(body.next_review_due, 'next_review_due'), approve, body.reviewed === true, request.auth.tenant_id
      ]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { risk_profile: result.rows[0] }, 200, 'ICP_RISK_PROFILE_UPDATED', { risk_profile_id: profileId });
  }));

  router.get('/audits', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const client = response.locals.dbClient;
    const audits = await client.query(`SELECT * FROM icp_audit_logs WHERE tenant_id = $1 ORDER BY conducted_date DESC, created_at DESC`, [request.auth.tenant_id]);
    const actions = await client.query(
      `SELECT a.*, assignee.email AS assigned_to_email, assigner.email AS assigned_by_email
         FROM icp_corrective_actions a
         LEFT JOIN users assignee ON assignee.id = a.assigned_to
         LEFT JOIN users assigner ON assigner.id = a.assigned_by
        WHERE a.tenant_id = $1
        ORDER BY a.due_date, a.created_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { audits: audits.rows, corrective_actions: actions.rows }, 200, 'ICP_AUDITS_VIEWED', { audits: audits.rowCount, corrective_actions: actions.rowCount });
  }));

  router.post('/audits', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const conductedBy = body.conducted_by ? await tenantUser(response.locals.dbClient, request.auth.tenant_id, assertUuid(body.conducted_by, 'conducted_by')) : null;
    const result = await response.locals.dbClient.query(
      `INSERT INTO icp_audit_logs (
         tenant_id, audit_type, audit_scope, conducted_by, conducted_by_name,
         conducted_date, findings_summary, overall_result, criteria_scores, next_audit_due, report_doc_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        request.auth.tenant_id, assertEnum(body.audit_type, AUDIT_TYPES, 'audit_type'),
        optionalText(body.audit_scope), conductedBy?.id || null, optionalText(body.conducted_by_name) || conductedBy?.display_name || null,
        assertDate(body.conducted_date, 'conducted_date', { required: true }), optionalText(body.findings_summary),
        body.overall_result == null ? null : assertEnum(body.overall_result, AUDIT_RESULTS, 'overall_result'),
        body.criteria_scores == null ? null : JSON.stringify(body.criteria_scores),
        assertDate(body.next_audit_due, 'next_audit_due'), assertUuid(body.report_doc_id, 'report_doc_id', { required: false })
      ]
    );
    await complete(request, response, { audit: result.rows[0] }, 201, 'ICP_AUDIT_CREATED', { audit_id: result.rows[0].id });
  }));

  router.patch('/audits/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const auditId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const result = await response.locals.dbClient.query(
      `UPDATE icp_audit_logs
          SET audit_scope = COALESCE($3, audit_scope),
              conducted_date = COALESCE($4, conducted_date),
              findings_summary = CASE WHEN $5::boolean THEN $6 ELSE findings_summary END,
              overall_result = COALESCE($7, overall_result),
              criteria_scores = CASE WHEN $8::boolean THEN $9 ELSE criteria_scores END,
              next_audit_due = CASE WHEN $10::boolean THEN $11 ELSE next_audit_due END,
              report_doc_id = CASE WHEN $12::boolean THEN $13 ELSE report_doc_id END
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [
        auditId, request.auth.tenant_id, optionalText(body.audit_scope),
        body.conducted_date === undefined ? null : assertDate(body.conducted_date, 'conducted_date'),
        body.findings_summary !== undefined, optionalText(body.findings_summary),
        body.overall_result == null ? null : assertEnum(body.overall_result, AUDIT_RESULTS, 'overall_result'),
        body.criteria_scores !== undefined, body.criteria_scores == null ? null : JSON.stringify(body.criteria_scores),
        body.next_audit_due !== undefined, assertDate(body.next_audit_due, 'next_audit_due'),
        body.report_doc_id !== undefined, assertUuid(body.report_doc_id, 'report_doc_id', { required: false })
      ]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { audit: result.rows[0] }, 200, 'ICP_AUDIT_UPDATED', { audit_id: auditId });
  }));

  router.get('/corrective-actions', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT a.*, assignee.email AS assigned_to_email
         FROM icp_corrective_actions a
         LEFT JOIN users assignee ON assignee.id = a.assigned_to
        WHERE a.tenant_id = $1
        ORDER BY a.status, a.due_date, a.created_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { corrective_actions: result.rows }, 200, 'ICP_CORRECTIVE_ACTIONS_VIEWED', { count: result.rowCount });
  }));

  router.post('/corrective-actions', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const client = response.locals.dbClient;
    const auditId = assertUuid(body.audit_log_id, 'audit_log_id');
    const audit = await client.query(`SELECT id FROM icp_audit_logs WHERE id = $1 AND tenant_id = $2`, [auditId, request.auth.tenant_id]);
    if (!audit.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['audit_log_id'] });
    const assignedTo = await tenantUser(client, request.auth.tenant_id, assertUuid(body.assigned_to, 'assigned_to'));
    const finding = text(body.finding_description);
    if (!finding) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['finding_description'] });
    const criterion = body.criterion_reference == null ? null : Number(body.criterion_reference);
    if (criterion != null && (!Number.isInteger(criterion) || criterion < 1 || criterion > 9)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['criterion_reference'] });
    const result = await client.query(
      `INSERT INTO icp_corrective_actions (
         tenant_id, audit_log_id, finding_description, criterion_reference, severity,
         assigned_to, assigned_by, due_date
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [request.auth.tenant_id, auditId, finding, criterion, assertEnum(body.severity, ACTION_SEVERITIES, 'severity'), assignedTo.id, request.auth.user_id, assertDate(body.due_date, 'due_date', { required: true })]
    );
    await complete(request, response, { corrective_action: result.rows[0] }, 201, 'ICP_CORRECTIVE_ACTION_CREATED', { corrective_action_id: result.rows[0].id });
  }));

  router.patch('/corrective-actions/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const actionId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const client = response.locals.dbClient;
    const status = body.status == null ? null : assertEnum(body.status, ACTION_STATUSES, 'status');
    const result = await client.query(
      `UPDATE icp_corrective_actions
          SET status = COALESCE($3, status),
              due_date = COALESCE($4, due_date),
              resolution_description = CASE WHEN $5::boolean THEN $6 ELSE resolution_description END,
              resolved_date = CASE WHEN $7::boolean THEN $8 ELSE resolved_date END,
              effectiveness_assessment = CASE WHEN $9::boolean THEN $10 ELSE effectiveness_assessment END,
              effectiveness_confirmed_by = CASE WHEN $9::boolean THEN $2 ELSE effectiveness_confirmed_by END,
              assigned_to = COALESCE($11, assigned_to)
        WHERE id = $1 AND tenant_id = $12
        RETURNING *`,
      [
        actionId, request.auth.user_id, status,
        body.due_date === undefined ? null : assertDate(body.due_date, 'due_date'),
        body.resolution_description !== undefined, optionalText(body.resolution_description),
        status === 'RESOLVED', status === 'RESOLVED' ? new Date().toISOString().slice(0, 10) : null,
        body.effectiveness_assessment !== undefined || status === 'VERIFIED', optionalText(body.effectiveness_assessment),
        body.assigned_to === undefined ? null : (await tenantUser(client, request.auth.tenant_id, assertUuid(body.assigned_to, 'assigned_to')))?.id,
        request.auth.tenant_id
      ]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { corrective_action: result.rows[0] }, 200, 'ICP_CORRECTIVE_ACTION_UPDATED', { corrective_action_id: actionId, status: result.rows[0].status });
  }));

  router.post('/whistleblower', asyncHandler(async (request, response) => {
    const body = request.body || {};
    const tenantId = assertUuid(body.tenant_id, 'tenant_id');
    const category = assertEnum(body.category, WHISTLEBLOWER_CATEGORIES, 'category');
    const description = text(body.description);
    if (!description) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['description'] });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tenant = await client.query(`SELECT id FROM tenants WHERE id = $1 AND status = 'ACTIVE'`, [tenantId]);
      if (!tenant.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenant_id'] });
      const result = await client.query(
        `INSERT INTO icp_whistleblower_reports (tenant_id, category, description, is_anonymous)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id, submitted_at, category, is_anonymous, status`,
        [tenantId, category, description]
      );
      await client.query('COMMIT');
      client.release();
      response.status(201).json({ report: result.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
      throw error;
    }
  }));

  router.get('/whistleblower', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT id, submitted_at, category, description, is_anonymous, status,
              reviewed_by, reviewed_at, resolution_notes
         FROM icp_whistleblower_reports
        WHERE tenant_id = $1
        ORDER BY submitted_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { reports: result.rows }, 200, 'ICP_WHISTLEBLOWER_VIEWED', { count: result.rowCount });
  }));

  // ── Red flag rules (platform-level lookup, no tenant filter needed) ──────────
  router.get('/red-flag-rules', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const client = response.locals.dbClient || await pool.connect();
    const ownedClient = !response.locals.dbClient;
    try {
      const result = await client.query(
        `SELECT id, value_code, label_key, sort_order, metadata, is_active
           FROM lookup_values
          WHERE type_code = 'RED_FLAG' AND is_active = TRUE
          ORDER BY sort_order, value_code`
      );
      if (ownedClient) client.release();
      return response.json({ rules: result.rows });
    } catch (err) {
      if (ownedClient) client.release();
      throw err;
    }
  }));

  // ── ITT Policy ───────────────────────────────────────────────────────────────
  router.get('/itt-policy', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT * FROM icp_itt_policy WHERE tenant_id = $1 LIMIT 1`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { policy: result.rows[0] || null }, 200, 'ICP_ITT_POLICY_VIEWED', {});
  }));

  router.post('/itt-policy', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const client = response.locals.dbClient;
    const result = await client.query(
      `INSERT INTO icp_itt_policy (tenant_id, policy_documented, last_reviewed, covered_methods, approval_role, restricted_countries, notes, updated_by, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8, now())
       ON CONFLICT (tenant_id) DO UPDATE SET
         policy_documented = EXCLUDED.policy_documented,
         last_reviewed = EXCLUDED.last_reviewed,
         covered_methods = EXCLUDED.covered_methods,
         approval_role = EXCLUDED.approval_role,
         restricted_countries = EXCLUDED.restricted_countries,
         notes = EXCLUDED.notes,
         updated_by = EXCLUDED.updated_by,
         updated_at = now()
       RETURNING *`,
      [
        request.auth.tenant_id,
        body.policy_documented === true,
        optionalText(body.last_reviewed),
        JSON.stringify(Array.isArray(body.covered_methods) ? body.covered_methods : []),
        optionalText(body.approval_role) || 'CECO',
        JSON.stringify(Array.isArray(body.restricted_countries) ? body.restricted_countries : []),
        optionalText(body.notes),
        request.auth.user_id
      ]
    );
    await complete(request, response, { policy: result.rows[0] }, 200, 'ICP_ITT_POLICY_UPDATED', { tenant_id: request.auth.tenant_id });
  }));

  // ── Self-Disclosures ─────────────────────────────────────────────────────────
  router.get('/self-disclosures', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT d.*, u.email AS disclosed_by_email
         FROM icp_self_disclosures d
         LEFT JOIN users u ON u.id = d.disclosed_by
        WHERE d.tenant_id = $1
        ORDER BY d.created_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { disclosures: result.rows }, 200, 'ICP_SELF_DISCLOSURES_VIEWED', { count: result.rowCount });
  }));

  router.post('/self-disclosures', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const DISCLOSURE_TYPES = ['VOLUNTARY', 'MANDATORY', 'INTERNAL'];
    const STATUSES = ['DRAFT', 'SUBMITTED', 'CLOSED'];
    const result = await response.locals.dbClient.query(
      `INSERT INTO icp_self_disclosures
         (tenant_id, related_case_id, disclosure_type, violation_description, violation_date,
          discovery_date, disclosed_to, disclosed_at, disclosed_by, reference_number,
          outcome, outcome_date, legal_counsel_involved, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        request.auth.tenant_id,
        assertUuid(body.related_case_id, 'related_case_id', { required: false }),
        assertEnum(body.disclosure_type || 'VOLUNTARY', DISCLOSURE_TYPES, 'disclosure_type'),
        optionalText(body.violation_description),
        assertDate(body.violation_date, 'violation_date'),
        assertDate(body.discovery_date, 'discovery_date'),
        optionalText(body.disclosed_to),
        body.disclosed_at ? new Date(body.disclosed_at).toISOString() : null,
        request.auth.user_id,
        optionalText(body.reference_number),
        optionalText(body.outcome),
        assertDate(body.outcome_date, 'outcome_date'),
        body.legal_counsel_involved === true,
        assertEnum(body.status || 'DRAFT', STATUSES, 'status')
      ]
    );
    await complete(request, response, { disclosure: result.rows[0] }, 201, 'ICP_SELF_DISCLOSURE_CREATED', { id: result.rows[0].id });
  }));

  router.patch('/self-disclosures/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const id = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const STATUSES = ['DRAFT', 'SUBMITTED', 'CLOSED'];
    const result = await response.locals.dbClient.query(
      `UPDATE icp_self_disclosures
          SET status = COALESCE($3, status),
              outcome = COALESCE($4, outcome),
              outcome_date = COALESCE($5, outcome_date),
              resolution_notes = COALESCE($6, resolution_notes),
              updated_at = now()
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [
        id,
        request.auth.tenant_id,
        body.status ? assertEnum(body.status, STATUSES, 'status') : null,
        optionalText(body.outcome),
        assertDate(body.outcome_date, 'outcome_date'),
        optionalText(body.resolution_notes)
      ]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { disclosure: result.rows[0] }, 200, 'ICP_SELF_DISCLOSURE_UPDATED', { id });
  }));

  // ── Export Licences ──────────────────────────────────────────────────────────
  router.get('/licences', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const result = await response.locals.dbClient.query(
      `SELECT l.*,
              COALESCE((SELECT sum(value_used) FROM licence_utilisations WHERE licence_id = l.id AND tenant_id = l.tenant_id), 0) AS total_value_used,
              COALESCE((SELECT sum(quantity_used) FROM licence_utilisations WHERE licence_id = l.id AND tenant_id = l.tenant_id), 0) AS total_quantity_used
         FROM export_licences l
        WHERE l.tenant_id = $1
        ORDER BY l.expiry_date ASC NULLS LAST, l.created_at DESC`,
      [request.auth.tenant_id]
    );
    await complete(request, response, { licences: result.rows }, 200, 'ICP_LICENCES_VIEWED', { count: result.rowCount });
  }));

  router.post('/licences', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const body = request.body || {};
    const LICENCE_TYPES = ['INDIVIDUAL', 'GLOBAL', 'OPEN_GENERAL', 'EU_GENERAL'];
    const STATUSES = ['ACTIVE', 'EXPIRED', 'REVOKED', 'PENDING'];
    const result = await response.locals.dbClient.query(
      `INSERT INTO export_licences
         (tenant_id, licence_type, licence_number, issuing_authority, issue_date, expiry_date,
          status, authorised_goods_description, eccn_codes, authorised_value_total,
          authorised_value_currency, residual_value, authorised_quantity, residual_quantity,
          destination_countries, authorised_recipients, conditions_text, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        request.auth.tenant_id,
        assertEnum(body.licence_type || 'INDIVIDUAL', LICENCE_TYPES, 'licence_type'),
        optionalText(body.licence_number),
        optionalText(body.issuing_authority),
        assertDate(body.issue_date, 'issue_date'),
        assertDate(body.expiry_date, 'expiry_date'),
        assertEnum(body.status || 'ACTIVE', STATUSES, 'status'),
        optionalText(body.authorised_goods_description),
        Array.isArray(body.eccn_codes) ? body.eccn_codes : [],
        body.authorised_value_total != null ? Number(body.authorised_value_total) : null,
        optionalText(body.authorised_value_currency) || 'EUR',
        body.residual_value != null ? Number(body.residual_value) : null,
        body.authorised_quantity != null ? Number(body.authorised_quantity) : null,
        body.residual_quantity != null ? Number(body.residual_quantity) : null,
        Array.isArray(body.destination_countries) ? body.destination_countries : [],
        JSON.stringify(Array.isArray(body.authorised_recipients) ? body.authorised_recipients : []),
        optionalText(body.conditions_text),
        request.auth.user_id
      ]
    );
    await complete(request, response, { licence: result.rows[0] }, 201, 'ICP_LICENCE_CREATED', { id: result.rows[0].id });
  }));

  router.patch('/licences/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const licenceId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const STATUSES = ['ACTIVE', 'EXPIRED', 'REVOKED', 'PENDING'];
    const result = await response.locals.dbClient.query(
      `UPDATE export_licences
          SET status = COALESCE($3, status),
              expiry_date = COALESCE($4, expiry_date),
              residual_value = COALESCE($5, residual_value),
              residual_quantity = COALESCE($6, residual_quantity),
              conditions_text = COALESCE($7, conditions_text),
              updated_at = now()
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [
        licenceId,
        request.auth.tenant_id,
        body.status ? assertEnum(body.status, STATUSES, 'status') : null,
        assertDate(body.expiry_date, 'expiry_date'),
        body.residual_value != null ? Number(body.residual_value) : null,
        body.residual_quantity != null ? Number(body.residual_quantity) : null,
        optionalText(body.conditions_text)
      ]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { licence: result.rows[0] }, 200, 'ICP_LICENCE_UPDATED', { id: licenceId });
  }));

  router.get('/licences/:id/utilisations', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const licenceId = assertUuid(request.params.id, 'id');
    const result = await response.locals.dbClient.query(
      `SELECT u.*, u2.email AS recorded_by_email
         FROM licence_utilisations u
         LEFT JOIN users u2 ON u2.id = u.recorded_by
        WHERE u.licence_id = $1 AND u.tenant_id = $2
        ORDER BY u.utilisation_date DESC, u.created_at DESC`,
      [licenceId, request.auth.tenant_id]
    );
    await complete(request, response, { utilisations: result.rows }, 200, 'ICP_LICENCE_UTILISATIONS_VIEWED', { licence_id: licenceId });
  }));

  router.post('/licences/:id/utilisations', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const licenceId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const licence = await response.locals.dbClient.query(
      `SELECT id FROM export_licences WHERE id = $1 AND tenant_id = $2`,
      [licenceId, request.auth.tenant_id]
    );
    if (!licence.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const result = await response.locals.dbClient.query(
      `INSERT INTO licence_utilisations
         (tenant_id, licence_id, case_id, utilisation_date, value_used, quantity_used,
          recipient_name, destination_country, shipment_reference, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        request.auth.tenant_id,
        licenceId,
        assertUuid(body.case_id, 'case_id', { required: false }),
        assertDate(body.utilisation_date, 'utilisation_date') || new Date().toISOString().slice(0, 10),
        body.value_used != null ? Number(body.value_used) : 0,
        body.quantity_used != null ? Number(body.quantity_used) : 0,
        optionalText(body.recipient_name),
        optionalText(body.destination_country),
        optionalText(body.shipment_reference),
        request.auth.user_id
      ]
    );
    await complete(request, response, { utilisation: result.rows[0] }, 201, 'ICP_LICENCE_UTILISATION_RECORDED', { licence_id: licenceId });
  }));

  // ── Audit Readiness ──────────────────────────────────────────────────────────
  router.get('/audit-readiness', ...chain(READ_ROLES), asyncHandler(async (request, response) => {
    const tid = request.auth.tenant_id;
    const client = response.locals.dbClient;

    const health = await calculateHealth(client, tid);
    const licences = await client.query(`SELECT count(*)::int AS c FROM export_licences WHERE tenant_id = $1 AND status = 'ACTIVE'`, [tid]);
    const disclosures = await client.query(`SELECT count(*)::int AS c FROM icp_self_disclosures WHERE tenant_id = $1`, [tid]);
    const ittPolicy = await client.query(`SELECT policy_documented, last_reviewed FROM icp_itt_policy WHERE tenant_id = $1 LIMIT 1`, [tid]);
    const redFlagCount = await client.query(`SELECT count(*)::int AS c FROM case_red_flag_assessments WHERE tenant_id = $1 AND flag_count > 0`, [tid]);

    const ittPol = ittPolicy.rows[0] || {};
    const hasActiveLicences = licences.rows[0]?.c > 0;

    const criteria = { ...health.criteria };

    // Criterion 5 enhancement: ITT policy
    const base5 = criteria['5']?.score || 0;
    const ittBonus = ittPol.policy_documented ? 20 : 0;
    criteria['5'] = {
      ...criteria['5'],
      score: Math.min(100, base5 + ittBonus),
      itt_policy_documented: Boolean(ittPol.policy_documented),
      itt_last_reviewed: ittPol.last_reviewed || null
    };

    // Criterion 6 enhancement: licence monitoring
    const base6 = criteria['6']?.score || 0;
    const licenceBonus = hasActiveLicences ? 25 : 0;
    criteria['6'] = {
      ...criteria['6'],
      score: Math.min(100, base6 + licenceBonus),
      active_licences: licences.rows[0]?.c || 0
    };

    const overallHealth = Math.round(Object.values(criteria).reduce((s, c) => s + c.score, 0) / 9);

    const checklist = {
      management_commitment: criteria['1'].score === 100,
      risk_analysis_current: criteria['2'].score === 100,
      org_structure: criteria['3'].score === 100,
      staff_qualified: criteria['4'].score === 100,
      process_manual_current: (criteria['5'].score || 0) >= 50,
      itt_policy_documented: Boolean(ittPol.policy_documented),
      export_licences_monitored: hasActiveLicences,
      self_disclosures_recorded: disclosures.rows[0]?.c > 0,
      red_flag_assessments_conducted: redFlagCount.rows[0]?.c > 0,
      staff_trained: criteria['7'].score === 100,
      icp_audit_conducted: criteria['8'].score === 100
    };

    await complete(request, response, {
      criteria,
      overall_health: overallHealth,
      checklist,
      active_licences: licences.rows[0]?.c || 0,
      self_disclosures: disclosures.rows[0]?.c || 0,
      red_flag_assessments: redFlagCount.rows[0]?.c || 0
    }, 200, 'ICP_AUDIT_READINESS_VIEWED', { tenant_id: tid });
  }));

  router.patch('/whistleblower/:id', ...chain(ADMIN_ROLES), asyncHandler(async (request, response) => {
    const reportId = assertUuid(request.params.id, 'id');
    const body = request.body || {};
    const status = body.status == null ? null : assertEnum(body.status, ['OPEN', 'UNDER_REVIEW', 'CLOSED'], 'status');
    const result = await response.locals.dbClient.query(
      `UPDATE icp_whistleblower_reports
          SET status = COALESCE($3, status),
              resolution_notes = CASE WHEN $4::boolean THEN $5 ELSE resolution_notes END,
              reviewed_by = CASE WHEN $3 IS NOT NULL THEN $2 ELSE reviewed_by END,
              reviewed_at = CASE WHEN $3 IS NOT NULL THEN now() ELSE reviewed_at END
        WHERE id = $1 AND tenant_id = $6
        RETURNING id, submitted_at, category, description, is_anonymous, status, reviewed_by, reviewed_at, resolution_notes`,
      [reportId, request.auth.user_id, status, body.resolution_notes !== undefined, optionalText(body.resolution_notes), request.auth.tenant_id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { report: result.rows[0] }, 200, 'ICP_WHISTLEBLOWER_UPDATED', { report_id: reportId, status: result.rows[0].status });
  }));

  return router;
}

module.exports = { calculateHealth, icpRouter };