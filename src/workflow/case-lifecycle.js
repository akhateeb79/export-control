'use strict';

const { writeAudit } = require('../../api/audit');
const { ApiError } = require('../../api/errors');
const { createNotificationService } = require('../services/notification');

const CASE_STATES = Object.freeze([
  'DRAFT',
  'SCREENING',
  'CLASSIFICATION',
  'ASSESSMENT',
  'DETERMINATION',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'REFERRED'
]);

const TRANSITIONS = Object.freeze({
  DRAFT: Object.freeze(['SCREENING']),
  SCREENING: Object.freeze(['CLASSIFICATION']),
  CLASSIFICATION: Object.freeze(['ASSESSMENT']),
  ASSESSMENT: Object.freeze(['DETERMINATION']),
  DETERMINATION: Object.freeze(['PENDING_REVIEW']),
  PENDING_REVIEW: Object.freeze(['APPROVED', 'REJECTED', 'REFERRED']),
  APPROVED: Object.freeze([]),
  REJECTED: Object.freeze([]),
  REFERRED: Object.freeze([])
});

function assertKnownState(state) {
  if (!CASE_STATES.includes(state)) {
    throw new ApiError(409, 'IMMUTABLE_RULE', { rule: 'WORKFLOW_STATE_CONFIGURATION', state });
  }
}

function assertTransition(fromState, toState) {
  assertKnownState(fromState);
  assertKnownState(toState);
  if (!TRANSITIONS[fromState].includes(toState)) {
    throw new ApiError(409, 'IMMUTABLE_RULE', {
      rule: 'WORKFLOW_TRANSITION',
      from_state: fromState,
      to_state: toState
    });
  }
}

async function hasScreeningRecord(client, tenantId, caseId) {
  const result = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM screening_results
        WHERE tenant_id = $1 AND case_id = $2
     ) AS recorded`,
    [tenantId, caseId]
  );
  return result.rows[0]?.recorded === true;
}

async function hasClassificationRecord(client, tenantId, caseId) {
  const result = await client.query(
    `SELECT (
       EXISTS (
         SELECT 1 FROM case_products
          WHERE tenant_id = $1 AND case_id = $2
       )
       AND NOT EXISTS (
         SELECT 1
           FROM case_products cp
          WHERE cp.tenant_id = $1 AND cp.case_id = $2
            AND NOT EXISTS (
              SELECT 1
                FROM classification_results cr
               WHERE cr.tenant_id = cp.tenant_id
                 AND cr.case_id = cp.case_id
                 AND cr.product_id = cp.product_id
            )
       )
     ) AS recorded`,
    [tenantId, caseId]
  );
  return result.rows[0]?.recorded === true;
}

async function hasConfirmedSanctionsMatch(client, tenantId, caseId) {
  const result = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM screening_results sr
         JOIN list_sources ls ON ls.code = sr.source_code
        WHERE sr.tenant_id = $1 AND sr.case_id = $2
          AND sr.status = 'CONFIRMED_HIT'
          AND ls.is_blocking = TRUE
     ) AS blocked`,
    [tenantId, caseId]
  );
  return result.rows[0]?.blocked === true;
}

function actorDetails(actor) {
  if (!actor) return {};
  if (typeof actor === 'string') return { actorId: actor, actorType: 'USER' };
  return {
    actorId: actor.id || actor.user_id || null,
    actorType: actor.type || actor.actorType || 'USER'
  };
}

function createCaseLifecycle({ auditWriter = writeAudit, notificationService } = {}) {
  const notifications = notificationService || createNotificationService();

  async function transition(client, {
    tenantId, caseId, toState, actor, rationale, metadata = {}
  }) {
    if (!tenantId || !caseId || !toState) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenantId', 'caseId', 'toState'] });
    }
    const current = await client.query(
      `SELECT id, tenant_id, state, fired_rule_code
         FROM compliance_cases
        WHERE id = $1 AND tenant_id = $2
        FOR UPDATE`,
      [caseId, tenantId]
    );
    const caseRecord = current.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    assertTransition(caseRecord.state, toState);

    const permanentlyBlocked = await hasConfirmedSanctionsMatch(client, tenantId, caseId);
    if (permanentlyBlocked && toState !== 'REJECTED') {
      throw new ApiError(409, 'IMMUTABLE_RULE', { rule: 'CONFIRMED_SANCTIONS_MATCH' });
    }
    if (toState === 'APPROVED') {
      const [screened, classified] = await Promise.all([
        hasScreeningRecord(client, tenantId, caseId),
        hasClassificationRecord(client, tenantId, caseId)
      ]);
      if (!screened || !classified) {
        throw new ApiError(409, 'IMMUTABLE_RULE', {
          rule: 'APPROVAL_REQUIRES_SCREENING_AND_CLASSIFICATION',
          screening_record: screened,
          classification_record: classified
        });
      }
    }

    const actorInfo = actorDetails(actor);
    const auditEvent = {
      tenantId,
      caseId,
      eventType: 'CASE_STATE_TRANSITION',
      actorType: actorInfo.actorType,
      actorId: actorInfo.actorId,
      beforeState: { state: caseRecord.state },
      afterState: { state: toState, ...metadata },
      rationale: rationale || null
    };
    await auditWriter(client, auditEvent);
    await client.query(
      `UPDATE compliance_cases
          SET state = $3
        WHERE id = $1 AND tenant_id = $2`,
      [caseId, tenantId, toState]
    );
    await notifications.notifyTransition(client, {
      tenantId,
      caseId,
      fromState: caseRecord.state,
      toState,
      actor: actor || null,
      metadata
    });
    return {
      case_id: caseId,
      from_state: caseRecord.state,
      state: toState,
      audit_written: true
    };
  }

  return { transition };
}

module.exports = {
  CASE_STATES,
  TRANSITIONS,
  createCaseLifecycle,
  hasClassificationRecord,
  hasConfirmedSanctionsMatch,
  hasScreeningRecord
};