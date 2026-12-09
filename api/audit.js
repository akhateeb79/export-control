'use strict';

const crypto = require('node:crypto');
const { uuidV7 } = require('./db');

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value ?? null;
}

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

// Postgres caps NOTIFY payloads at 8000 bytes; a full before/after state (e.g. a
// LICENCE determination with assessment snapshots) can exceed that and abort the
// whole transaction with 22023. The case-monitor SSE listener only needs a handful
// of lightweight fields from each state blob — the authoritative full record is
// always persisted in audit_events and re-fetchable by audit_event_id — so project
// the notify payload down to just those fields.
function monitorState(state) {
  if (!state || typeof state !== 'object') return state ?? null;
  const slim = {};
  for (const key of ['state', 'agent', 'agent_code', 'error_code', 'retry_count', 'will_retry']) {
    if (state[key] !== undefined) slim[key] = state[key];
  }
  return slim;
}

async function writeAudit(client, event) {
  const auditId = uuidV7();
  const previous = await client.query(
    `SELECT entry_hash
       FROM audit_events
      WHERE tenant_id IS NOT DISTINCT FROM $1
      ORDER BY sequence_no DESC, occurred_at DESC
      LIMIT 1`,
    [event.tenantId]
  );
  const prevHash = previous.rows[0]?.entry_hash || null;
  const canonical = JSON.stringify(stable({
    tenantId: event.tenantId,
    caseId: event.caseId || null,
    eventType: event.eventType,
    actorType: event.actorType,
    actorId: event.actorId || null,
    agentVersionId: event.agentVersionId || null,
    beforeState: event.beforeState || null,
    afterState: event.afterState || null,
    rationale: event.rationale || null
  }));
  const entryHash = hash(`${prevHash || ''}|${canonical}`);

  await client.query(
    `INSERT INTO audit_events (
       id, tenant_id, case_id, event_type, actor_type, actor_id, agent_version_id,
       before_state, after_state, rationale, prev_hash, entry_hash
     ) VALUES ($1, $2, $3::uuid, $4, $5, $6, $7::uuid, $8::jsonb, $9::jsonb, $10, $11, $12)`,
    [
      auditId,
      event.tenantId,
      event.caseId || null,
      event.eventType,
      event.actorType,
      event.actorId || null,
      event.agentVersionId || null,
      event.beforeState ? JSON.stringify(event.beforeState) : null,
      event.afterState ? JSON.stringify(event.afterState) : null,
      event.rationale || null,
      prevHash,
      entryHash
    ]
  );
  if (event.caseId) {
    await client.query(
      `SELECT pg_notify($1, $2)`,
      [
        `case_monitor_${event.caseId}`,
        JSON.stringify({
          audit_event_id: auditId,
          case_id: event.caseId,
          event_type: event.eventType,
          actor_type: event.actorType,
          before_state: monitorState(event.beforeState),
          after_state: monitorState(event.afterState),
          rationale: typeof event.rationale === 'string' ? event.rationale.slice(0, 2000) : (event.rationale || null)
        })
      ]
    );
  }
  return auditId;
}

module.exports = { writeAudit };