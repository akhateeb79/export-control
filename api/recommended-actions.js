'use strict';

const express = require('express');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');
const {
  generateRecommendedActions,
  evaluatePortfolioActions
} = require('../src/services/recommendedActionsEngine');

const READ_ROLES = ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'API_CLIENT', 'SUPER_ADMIN', 'COMPLIANCE_VIEWER'];
const ACTION_ROLES = ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN'];
const PORTFOLIO_ROLES = ['COMPLIANCE_ADMIN'];

function chain(middleware, roles) {
  return [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(roles)
  ];
}

function text(value) {
  return String(value || '').trim();
}

function dateValue(value, field) {
  if (!value) throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, 'VALIDATION_FAILED', { fields: [field] });
  return String(value).slice(0, 10);
}

async function tenantUser(client, tenantId, userId) {
  const result = await client.query(
    `SELECT id, role
       FROM users
      WHERE id = $1 AND tenant_id = $2 AND status = 'ACTIVE'`,
    [userId, tenantId]
  );
  if (!result.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['assigned_to'] });
  return result.rows[0];
}

async function createIcpCorrectiveAction(client, {
  tenantId, actorId, action, assignedTo, criterion, dueDate, severity
}) {
  const assignee = await tenantUser(client, tenantId, assignedTo || actorId);
  const criterionReference = criterion == null ? action.icp_criterion : Number(criterion);
  if (criterionReference != null && (!Number.isInteger(criterionReference) || criterionReference < 1 || criterionReference > 9)) {
    throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['criterion_reference'] });
  }
  const severityValue = severity || (action.urgency === 'IMMEDIATE' ? 'CRITICAL' : action.urgency === 'PROGRAMME' ? 'MAJOR' : 'MINOR');
  if (!['MINOR', 'MAJOR', 'CRITICAL'].includes(severityValue)) {
    throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['severity'] });
  }
  const audit = await client.query(
    `INSERT INTO icp_audit_logs (
       tenant_id, audit_type, audit_scope, conducted_by, conducted_by_name,
       conducted_date, findings_summary, overall_result, criteria_scores
     )
     SELECT $1, 'SYSTEM_RELATED', 'Recommended action', $2,
            COALESCE(display_name, email), CURRENT_DATE, $3, 'MAJOR_ISSUES',
            CASE WHEN $4::int IS NULL THEN '{}'::jsonb
                 ELSE jsonb_build_object($4::text, jsonb_build_object('score', 0, 'source', 'recommended_action'))
            END
       FROM users
      WHERE id = $2 AND tenant_id = $1
     RETURNING id`,
    [tenantId, actorId, action.description, criterionReference]
  );
  if (!audit.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['actor'] });
  const corrective = await client.query(
    `INSERT INTO icp_corrective_actions (
       tenant_id, audit_log_id, finding_description, criterion_reference,
       severity, assigned_to, assigned_by, due_date
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      tenantId, audit.rows[0].id, action.description, criterionReference,
      severityValue, assignee.id, actorId,
      dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
    ]
  );
  await client.query(
    `UPDATE case_recommended_actions
        SET corrective_action_id = $3, status = 'AUTO_CREATED_ICP',
            resolved_by = $4, resolved_at = now(),
            resolution_notes = 'ICP corrective action created'
      WHERE id = $1 AND tenant_id = $2`,
    [action.id, tenantId, corrective.rows[0].id, actorId]
  );
  return corrective.rows[0];
}

function grouped(rows) {
  const now = Date.now();
  const open = rows.filter((item) => ['OPEN', 'IN_PROGRESS', 'ESCALATED'].includes(item.status));
  const overdue = open.filter((item) => item.deadline_at && new Date(item.deadline_at).getTime() < now);
  const dueToday = open.filter((item) => item.deadline_at && new Date(item.deadline_at).toDateString() === new Date().toDateString());
  const week = now + 7 * 86400000;
  const dueThisWeek = open.filter((item) => item.deadline_at && new Date(item.deadline_at).getTime() >= now && new Date(item.deadline_at).getTime() <= week);
  return {
    immediate: rows.filter((item) => item.urgency === 'IMMEDIATE'),
    follow_up: rows.filter((item) => item.urgency === 'FOLLOW_UP'),
    programme: rows.filter((item) => item.urgency === 'PROGRAMME'),
    overdue,
    counts: {
      immediate: open.filter((item) => item.urgency === 'IMMEDIATE').length,
      follow_up: open.filter((item) => item.urgency === 'FOLLOW_UP').length,
      programme: open.filter((item) => item.urgency === 'PROGRAMME').length,
      overdue: overdue.length,
      due_today: dueToday.length,
      due_this_week: dueThisWeek.length,
      resolved_this_month: rows.filter((item) => item.status === 'RESOLVED' && item.resolved_at && new Date(item.resolved_at).getMonth() === new Date().getMonth()).length
    }
  };
}

function recommendedActionsRouter({ middleware, notification } = {}) {
  const router = express.Router();
  const readChain = chain(middleware, READ_ROLES);
  const actionChain = chain(middleware, ACTION_ROLES);
  const portfolioChain = chain(middleware, PORTFOLIO_ROLES);

  router.post('/cases/:id/evaluate', ...actionChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const result = await generateRecommendedActions(request.params.id, request.auth.tenant_id, client);
    await writeAudit(client, {
      tenantId: request.auth.tenant_id,
      caseId: request.params.id,
      actorType: 'USER',
      actorId: request.auth.user_id,
      eventType: 'RECOMMENDED_ACTIONS_GENERATED',
      afterState: { generated_count: result.generated_count }
    });
    const immediate = result.actions.filter((item) => item.urgency === 'IMMEDIATE' && ['OPEN', 'IN_PROGRESS', 'ESCALATED'].includes(item.status));
    if (immediate.length && notification?.notifyRecommendedActions) {
      await notification.notifyRecommendedActions(client, {
        tenantId: request.auth.tenant_id,
        caseId: request.params.id,
        count: immediate.length,
        actions: immediate
      });
    }
    response.locals.result = { status: 200, body: result };
    response.locals.auditEvent = { caseId: request.params.id, eventType: 'RECOMMENDED_ACTIONS_EVALUATED', afterState: { generated_count: result.generated_count } };
    next();
  }), middleware.finalize);

  router.get('/cases/:id/recommended-actions', ...readChain, asyncHandler(async (request, response, next) => {
    const result = await response.locals.dbClient.query(
      `SELECT a.*, c.case_ref,
              (a.deadline_at IS NOT NULL AND a.deadline_at < now()
               AND a.status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED')) AS overdue
         FROM case_recommended_actions a
         LEFT JOIN compliance_cases c ON c.id = a.case_id AND c.tenant_id = a.tenant_id
        WHERE a.tenant_id = $1 AND a.case_id = $2
        ORDER BY CASE a.urgency WHEN 'IMMEDIATE' THEN 1 WHEN 'FOLLOW_UP' THEN 2 ELSE 3 END,
                 a.deadline_at NULLS LAST, a.generated_at DESC`,
      [request.auth.tenant_id, request.params.id]
    );
    response.locals.result = { status: 200, body: { actions: result.rows, ...grouped(result.rows) } };
    response.locals.auditEvent = { caseId: request.params.id, eventType: 'RECOMMENDED_ACTIONS_VIEWED', afterState: { count: result.rowCount } };
    next();
  }), middleware.finalize);

  router.get('/recommended-actions', ...readChain, asyncHandler(async (request, response, next) => {
    const clauses = ['a.tenant_id = $1'];
    const params = [request.auth.tenant_id];
    for (const [column, value] of [
      ['urgency', request.query.urgency],
      ['status', request.query.status],
      ['category', request.query.category],
      ['responsible_role', request.query.responsible || request.query.responsible_role]
    ]) {
      if (!value || value === 'ALL') continue;
      params.push(String(value).toUpperCase());
      clauses.push(`a.${column} = $${params.length}`);
    }
    if (!request.query.status) {
      clauses.push(`a.status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED')`);
    }
    if (request.query.overdue_only === 'true') {
      clauses.push(`a.deadline_at < now() AND a.status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED')`);
    }
    const result = await response.locals.dbClient.query(
      `SELECT a.*, c.case_ref
         FROM case_recommended_actions a
         LEFT JOIN compliance_cases c ON c.id = a.case_id AND c.tenant_id = a.tenant_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY CASE WHEN a.deadline_at < now() AND a.status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED') THEN 0 ELSE 1 END,
                 CASE a.urgency WHEN 'IMMEDIATE' THEN 1 WHEN 'FOLLOW_UP' THEN 2 ELSE 3 END,
                 a.deadline_at NULLS LAST, a.generated_at DESC
        LIMIT $${params.length + 1}`,
      [...params, Math.min(500, Math.max(1, Number.parseInt(request.query.limit || '200', 10)))]
    );
    response.locals.result = { status: 200, body: { actions: result.rows, ...grouped(result.rows) } };
    response.locals.auditEvent = { eventType: 'RECOMMENDED_ACTIONS_LIST_VIEWED', afterState: { count: result.rowCount, filters: request.query } };
    next();
  }), middleware.finalize);

  router.post('/recommended-actions/evaluate-portfolio', ...portfolioChain, asyncHandler(async (request, response, next) => {
    const result = await evaluatePortfolioActions(request.auth.tenant_id, response.locals.dbClient);
    await writeAudit(response.locals.dbClient, {
      tenantId: request.auth.tenant_id,
      actorType: 'USER',
      actorId: request.auth.user_id,
      eventType: 'PORTFOLIO_RECOMMENDED_ACTIONS_GENERATED',
      afterState: { generated_count: result.generated_count }
    });
    response.locals.result = { status: 200, body: result };
    response.locals.auditEvent = { eventType: 'PORTFOLIO_RECOMMENDED_ACTIONS_EVALUATED', afterState: { generated_count: result.generated_count } };
    next();
  }), middleware.finalize);

  router.patch(['/recommended-actions/:id', '/cases/recommended-actions/:id'], ...actionChain, asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const actionResult = await client.query(
      `SELECT * FROM case_recommended_actions WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const actionRecord = actionResult.rows[0];
    if (!actionRecord) throw new ApiError(404, 'NOT_FOUND');
    const status = request.body?.status ? String(request.body.status).toUpperCase() : null;
    if (status && !['OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED', 'ESCALATED'].includes(status)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['status'] });
    }
    const notes = text(request.body?.resolution_notes);
    const dismissedReason = text(request.body?.dismissed_reason);
    if (status === 'RESOLVED' && notes.length < 20) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['resolution_notes'] });
    if (status === 'DISMISSED' && !dismissedReason) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['dismissed_reason'] });
    let correctiveAction = null;
    if (request.body?.create_icp_action === true) {
      correctiveAction = await createIcpCorrectiveAction(client, {
        tenantId: request.auth.tenant_id,
        actorId: request.auth.user_id,
        action: actionRecord,
        assignedTo: request.body.assigned_to,
        criterion: request.body.criterion_reference,
        dueDate: request.body.due_date ? dateValue(request.body.due_date, 'due_date') : null,
        severity: request.body.severity
      });
    } else if (status === 'RESOLVED' && actionRecord.auto_create_corrective_action) {
      correctiveAction = await createIcpCorrectiveAction(client, {
        tenantId: request.auth.tenant_id,
        actorId: request.auth.user_id,
        action: actionRecord
      });
    } else {
      const updated = await client.query(
        `UPDATE case_recommended_actions
            SET status = COALESCE($3, status),
                resolved_by = CASE WHEN $3 = 'RESOLVED' THEN $4 ELSE resolved_by END,
                resolved_at = CASE WHEN $3 = 'RESOLVED' THEN now() ELSE resolved_at END,
                resolution_notes = CASE WHEN $3 = 'RESOLVED' THEN $5 ELSE resolution_notes END,
                dismissed_reason = CASE WHEN $3 = 'DISMISSED' THEN $6 ELSE dismissed_reason END
          WHERE id = $1 AND tenant_id = $2
          RETURNING *`,
        [actionRecord.id, request.auth.tenant_id, status, request.auth.user_id, notes || null, dismissedReason || null]
      );
      actionRecord.status = updated.rows[0].status;
      actionRecord.resolution_notes = updated.rows[0].resolution_notes;
      actionRecord.dismissed_reason = updated.rows[0].dismissed_reason;
    }
    await writeAudit(client, {
      tenantId: request.auth.tenant_id,
      caseId: actionRecord.case_id,
      actorType: 'USER',
      actorId: request.auth.user_id,
      eventType: correctiveAction ? 'RECOMMENDED_ACTION_ICP_CREATED' : status === 'DISMISSED' ? 'ACTION_DISMISSED' : status === 'RESOLVED' ? 'ACTION_RESOLVED' : 'RECOMMENDED_ACTION_UPDATED',
      afterState: { action_id: actionRecord.id, status: correctiveAction ? 'AUTO_CREATED_ICP' : actionRecord.status, corrective_action_id: correctiveAction?.id || null },
      rationale: notes || dismissedReason || undefined
    });
    response.locals.result = { status: 200, body: { action: correctiveAction ? { ...actionRecord, status: 'AUTO_CREATED_ICP', corrective_action_id: correctiveAction.id } : actionRecord, corrective_action: correctiveAction } };
    response.locals.auditEvent = { caseId: actionRecord.case_id, eventType: 'RECOMMENDED_ACTION_UPDATED', afterState: { action_id: actionRecord.id } };
    next();
  }), middleware.finalize);

  return router;
}

module.exports = { recommendedActionsRouter };