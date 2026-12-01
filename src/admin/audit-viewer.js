'use strict';

const { ApiError } = require('../../api/errors');

function createAuditViewer() {
  async function list(client, {
    tenantId, actor, caseId, eventType, limit = 100, beforeSequence
  }) {
    if (!tenantId || !actor) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenantId', 'actor'] });
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 100));
    const params = [tenantId];
    const clauses = ['tenant_id = $1'];
    if (caseId) {
      params.push(caseId);
      clauses.push(`case_id = $${params.length}`);
    }
    if (eventType) {
      params.push(eventType);
      clauses.push(`event_type = $${params.length}`);
    }
    if (beforeSequence) {
      params.push(beforeSequence);
      clauses.push(`sequence_no < $${params.length}`);
    }
    params.push(safeLimit);
    const result = await client.query(
      `SELECT id, sequence_no, tenant_id, case_id, event_type, actor_type,
              actor_id, agent_version_id, before_state, after_state, rationale,
              occurred_at, prev_hash, entry_hash
         FROM audit_events
        WHERE ${clauses.join(' AND ')}
        ORDER BY sequence_no DESC
        LIMIT $${params.length}`,
      params
    );
    return result.rows;
  }

  async function get(client, { tenantId, actor, eventId }) {
    if (!tenantId || !actor || !eventId) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenantId', 'actor', 'eventId'] });
    }
    const result = await client.query(
      `SELECT id, sequence_no, tenant_id, case_id, event_type, actor_type,
              actor_id, agent_version_id, before_state, after_state, rationale,
              occurred_at, prev_hash, entry_hash
         FROM audit_events
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, eventId]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    return result.rows[0];
  }

  return { get, list };
}

module.exports = { createAuditViewer };