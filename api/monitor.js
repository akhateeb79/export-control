'use strict';

const express = require('express');
const PDFDocument = require('pdfkit');
const { ApiError, asyncHandler } = require('./errors');
const { beginPlatformTransaction, beginTenantTransaction, uuidV7 } = require('./db');
const { AGENTS, TERMINAL_STATES, loadCaseMonitorData } = require('../src/services/caseMonitorService');

const MONITOR_ROLES = ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'SUPER_ADMIN'];
const activeStreams = new Map();

// Shared LISTEN connection — one pg client for all monitor streams, never returned to pool.
let sharedListener = null;
const channelSubscribers = new Map(); // channel -> Set of callbacks

async function ensureSharedListener(pool) {
  if (sharedListener) return sharedListener;
  sharedListener = await pool.connect();
  sharedListener.on('notification', (msg) => {
    const subs = channelSubscribers.get(msg.channel);
    if (subs) for (const cb of subs) cb(msg);
  });
  sharedListener.on('error', (err) => {
    console.error('[monitor] shared listener error, reconnecting:', err.message);
    sharedListener = null;
    channelSubscribers.clear();
  });
  return sharedListener;
}

async function subscribeChannel(pool, channel, callback) {
  const listener = await ensureSharedListener(pool);
  if (!channelSubscribers.has(channel)) {
    channelSubscribers.set(channel, new Set());
    await listener.query(`LISTEN "${channel}"`).catch(() => {});
  }
  channelSubscribers.get(channel).add(callback);
}

async function unsubscribeChannel(channel, callback) {
  const subs = channelSubscribers.get(channel);
  if (!subs) return;
  subs.delete(callback);
  if (subs.size === 0) {
    channelSubscribers.delete(channel);
    sharedListener?.query(`UNLISTEN "${channel}"`).catch(() => {});
  }
}

function channelFor(caseId) {
  if (!/^[0-9a-f-]{36}$/i.test(caseId)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['case_id'] });
  return `case_monitor_${caseId}`;
}

function chain(middleware, roles = MONITOR_ROLES) {
  return [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.requireRoles(roles)
  ];
}

async function withMonitorTransaction(pool, request, operation) {
  const client = await pool.connect();
  try {
    let tenantId = request.auth.tenant_id;
    if (request.auth.role === 'SUPER_ADMIN' && request.auth.tenant_id == null) {
      await beginPlatformTransaction(client);
      const caseResult = await client.query(`SELECT tenant_id FROM compliance_cases WHERE id = $1`, [request.params.id]);
      tenantId = caseResult.rows[0]?.tenant_id;
    } else {
      await beginTenantTransaction(client, tenantId);
    }
    if (!tenantId) throw new ApiError(404, 'NOT_FOUND');
    const result = await operation(client, tenantId);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

function eventName(event) {
  const type = event.event_type || '';
  if (type.includes('RETRY')) return 'agent_retrying';
  if (type.includes('ACTION') || type.includes('RECOMMENDED_ACTION')) return 'actions_generated';
  if (type === 'ORCHESTRATION_FAILED' || type.includes('FAILED')) return 'agent_failed';
  if (type === 'CASE_STATE_CHANGED' || type === 'CASE_SUBMITTED_FOR_SCREENING') return 'state_changed';
  if (type === 'ORCHESTRATION_COMPLETED') return 'recommendation_ready';
  if (type.includes('CECO') || type === 'ORCHESTRATION_RISK_COMPLETED') return 'ceco_gate_triggered';
  if (type.includes('QUEUED')) return 'agent_started';
  if (type.includes('COMPLETED') || type.includes('RECORDED')) return 'agent_completed';
  return 'audit_event';
}

function eventData(payload) {
  const after = payload.after_state || {};
  const before = payload.before_state || {};
  const type = payload.event_type || '';
  if (type.includes('FAILED')) {
    return { agent_type: after.agent || after.agent_code || null, failed_at: new Date().toISOString(), error_code: after.error_code || type, error_message: payload.rationale || null, retry_count: after.retry_count || 0, will_retry: Boolean(after.will_retry) };
  }
  if (type.includes('RETRY')) {
    return { agent_type: after.agent || after.agent_code || null, step_number: after.stage || null, retry_number: after.retry_number || after.attempt || null, retry_at: new Date().toISOString(), fallback_model: after.fallback_model || null };
  }
  if (type === 'CASE_STATE_CHANGED' || type === 'CASE_SUBMITTED_FOR_SCREENING') {
    return { from_state: before.state || null, to_state: after.state || null, changed_at: new Date().toISOString(), trigger: payload.rationale || type };
  }
  if (type === 'ORCHESTRATION_COMPLETED') {
    return { recommendation: after.recommendation || null, risk_score: after.risk_score || null, weighted_confidence: after.weighted_confidence || null, primary_risk_factor: after.primary_risk_factor || null, generated_at: new Date().toISOString(), decision_quality_score: after.decision_quality_score || null, recommended_actions_count: after.recommended_actions_count || 0 };
  }
  if (type.includes('ACTION') || type.includes('RECOMMENDED_ACTION')) {
    return { generated_at: new Date().toISOString(), total_count: after.total_count || after.count || 0, immediate_count: after.immediate_count || 0, follow_up_count: after.follow_up_count || 0, programme_count: after.programme_count || 0 };
  }
  return { agent: after.agent || after.agent_code || null, step: after.stage || type, completed_at: new Date().toISOString(), detail: after };
}

function sendSse(response, event, data) {
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function formatPdfDuration(milliseconds) {
  return milliseconds == null ? '—' : `${Math.round(milliseconds)}ms`;
}

async function withSessionTransaction(pool, request, tenantId, operation) {
  const client = await pool.connect();
  try {
    if (request.auth.role === 'SUPER_ADMIN' && request.auth.tenant_id == null) await beginPlatformTransaction(client);
    else await beginTenantTransaction(client, tenantId);
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

async function registerMonitorSession(pool, request, { tenantId, caseId, clientId }) {
  return withSessionTransaction(pool, request, tenantId, (client) => client.query(
    `INSERT INTO case_monitor_sessions (id, tenant_id, case_id, user_id, client_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (client_id) DO UPDATE
       SET tenant_id = EXCLUDED.tenant_id, case_id = EXCLUDED.case_id,
           user_id = EXCLUDED.user_id, connected_at = now(),
           last_heartbeat_at = now(), disconnected_at = NULL`,
    [uuidV7(), tenantId, caseId, request.auth.user_id, clientId]
  ));
}

async function heartbeatMonitorSession(pool, request, stream) {
  try {
    await withSessionTransaction(pool, request, stream.tenantId, (client) => client.query(
      `UPDATE case_monitor_sessions SET last_heartbeat_at = now()
        WHERE client_id = $1 AND case_id = $2 AND user_id = $3`,
      [stream.clientId, stream.caseId, request.auth.user_id]
    ));
  } catch (error) {
    console.error(`Monitor heartbeat failed: ${error.message}`);
  }
}

async function disconnectMonitorSession(pool, request, stream) {
  try {
    await withSessionTransaction(pool, request, stream.tenantId, (client) => client.query(
      `UPDATE case_monitor_sessions SET disconnected_at = COALESCE(disconnected_at, now())
        WHERE client_id = $1 AND case_id = $2 AND user_id = $3`,
      [stream.clientId, stream.caseId, request.auth.user_id]
    ));
  } catch (error) {
    console.error(`Monitor session cleanup failed: ${error.message}`);
  }
}

function closeStream(stream) {
  if (!stream || stream.closed) return;
  stream.closed = true;
  clearInterval(stream.heartbeat);
  if (stream.closeReason) {
    try { sendSse(stream.response, 'stream_closed', { reason: stream.closeReason, final_state: stream.finalState || null }); } catch { /* client disconnected */ }
  }
  void unsubscribeChannel(stream.channel, stream.onNotification);
  activeStreams.delete(stream.key);
  stream.cleanup?.();
  if (!stream.response.writableEnded) stream.response.end();
}

function monitorRouter({ middleware, pool }) {
  const router = express.Router();

  router.get('/:id/monitor/snapshot', ...chain(middleware), asyncHandler(async (request, response) => {
    const caseId = request.params.id;
    if (!caseId || caseId === 'undefined') throw new ApiError(400, 'INVALID_CASE_ID');
    const snapshot = await withMonitorTransaction(pool, request, (client, tenantId) => loadCaseMonitorData(client, { caseId, tenantId }));
    if (!snapshot) throw new ApiError(404, 'NOT_FOUND');
    response.json({ ...snapshot, request_id: response.locals.requestId });
  }));

  router.get('/:id/monitor/audit-trail', ...chain(middleware), asyncHandler(async (request, response) => {
    const page = Math.max(1, Number.parseInt(request.query.page || '1', 10) || 1);
    const pageSize = Math.min(200, Math.max(1, Number.parseInt(request.query.limit || '50', 10) || 50));
    const result = await withMonitorTransaction(pool, request, async (client, tenantId) => {
      const params = [request.params.id, tenantId];
      const filters = [];
      if (request.query.agent) {
        params.push(String(request.query.agent).toUpperCase());
        filters.push(`(after_state->>'agent' = $${params.length} OR after_state->>'agent_code' = $${params.length})`);
      }
      if (request.query.event_type) {
        params.push(String(request.query.event_type).slice(0, 48));
        filters.push(`event_type = $${params.length}`);
      }
      if (request.query.q) {
        params.push(`%${String(request.query.q).slice(0, 120)}%`);
        filters.push(`(event_type ILIKE $${params.length} OR rationale ILIKE $${params.length} OR after_state::text ILIKE $${params.length})`);
      }
      const where = filters.length ? `AND ${filters.join(' AND ')}` : '';
      const count = await client.query(`SELECT count(*)::int AS total FROM audit_events WHERE case_id = $1 AND tenant_id = $2 ${where}`, params);
      params.push(pageSize, (page - 1) * pageSize);
      const rows = await client.query(
        `SELECT id, event_type, actor_type, actor_id, before_state, after_state, rationale, occurred_at
           FROM audit_events
          WHERE case_id = $1 AND tenant_id = $2 ${where}
          ORDER BY occurred_at DESC, sequence_no DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
      );
      return { events: rows.rows, total: count.rows[0]?.total || 0, page, page_size: pageSize };
    });
    response.json({ ...result, request_id: response.locals.requestId });
  }));

  router.get('/:id/monitor/export', ...chain(middleware), asyncHandler(async (request, response) => {
    const snapshot = await withMonitorTransaction(pool, request, (client, tenantId) => loadCaseMonitorData(client, { caseId: request.params.id, tenantId }));
    if (!snapshot) throw new ApiError(404, 'NOT_FOUND');
    response.setHeader('Content-Disposition', `attachment; filename="case-monitor-${snapshot.case_ref}.json"`);
    response.json({
      export_metadata: { case_ref: snapshot.case_ref, tenant: snapshot.tenant_name, exported_at: new Date().toISOString(), exported_by: request.auth.user_id, platform_version: 'control-desk' },
      case_summary: { case_ref: snapshot.case_ref, state: snapshot.case_state, submitted_at: snapshot.submitted_at, recommendation: snapshot.recommendation, risk_score: snapshot.overall_risk_score, weighted_confidence: snapshot.weighted_confidence },
      agent_executions: snapshot.agents,
      sequence_log: snapshot.sequence_log,
      audit_trail: snapshot.audit_trail,
      performance_metrics: {
        total_duration_ms: snapshot.timeline.total_duration_ms,
        per_agent_duration_ms: Object.fromEntries(snapshot.agents.map((agent) => [agent.agent_type, agent.duration_ms])),
        slowest_agent: snapshot.agents.filter((agent) => agent.duration_ms != null).sort((left, right) => right.duration_ms - left.duration_ms)[0]?.agent_type || null,
        fastest_agent: snapshot.agents.filter((agent) => agent.duration_ms != null).sort((left, right) => left.duration_ms - right.duration_ms)[0]?.agent_type || null,
        total_audit_events: snapshot.audit_trail.length,
        conflict_count: snapshot.conflicts.length
      },
      conflicts: snapshot.conflicts,
      recommended_actions: snapshot.recommended_actions
    });
  }));

  router.get('/:id/monitor/pdf', ...chain(middleware), asyncHandler(async (request, response) => {
    const snapshot = await withMonitorTransaction(pool, request, (client, tenantId) => loadCaseMonitorData(client, { caseId: request.params.id, tenantId }));
    if (!snapshot) throw new ApiError(404, 'NOT_FOUND');
    const pdf = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks = [];
    pdf.on('data', (chunk) => chunks.push(chunk));
    const finished = new Promise((resolve) => pdf.on('end', () => resolve(Buffer.concat(chunks))));
    const line = (label, value) => pdf.fontSize(9).fillColor('#334155').text(`${label}: ${value == null || value === '' ? '—' : String(value)}`);
    pdf.fontSize(20).fillColor('#0f172a').text(`Case Execution Report — ${snapshot.case_ref}`);
    pdf.moveDown().fontSize(9).fillColor('#64748b').text('AI-assisted compliance monitoring record. Compliance Officer and CECO review remains required.');
    pdf.moveDown();
    line('Tenant', snapshot.tenant_name); line('State', snapshot.case_state); line('Submitted', snapshot.submitted_at); line('Recommendation', snapshot.recommendation); line('Risk score', snapshot.overall_risk_score); line('Weighted confidence', snapshot.weighted_confidence);
    pdf.moveDown().fontSize(13).fillColor('#0f172a').text('Execution summary');
    line('Elapsed', `${snapshot.elapsed_ms || 0}ms`);
    line('Agents completed', `${snapshot.agents.filter((agent) => agent.status === 'COMPLETED').length}/${snapshot.agents.length}`);
    line('Decision quality', snapshot.decision_quality_grade ? `${snapshot.decision_quality_grade} (${snapshot.decision_quality_score})` : null);
    line('Recommended actions', snapshot.recommended_actions?.total_count || 0);
    for (const agent of snapshot.agents) {
      pdf.addPage().fontSize(15).fillColor('#0f172a').text(`${agent.execution_order}. ${agent.agent_name}`);
      pdf.moveDown(.35).fontSize(9).fillColor('#475569').text(`Status: ${agent.status} · Version ${agent.agent_version || '—'} · Model: ${agent.model_used || '—'}`);
      line('Started', agent.started_at); line('Completed', agent.completed_at); line('Duration', formatPdfDuration(agent.duration_ms)); line('Confidence', agent.result?.confidence_score == null ? null : `${Math.round(agent.result.confidence_score * 100)}%`);
      pdf.moveDown(.5).fontSize(11).fillColor('#0f172a').text('Key findings');
      for (const item of agent.result.key_findings || []) pdf.fontSize(9).fillColor('#334155').text(`• ${item}`);
      pdf.moveDown(.5).fontSize(11).fillColor('#0f172a').text('Result summary');
      pdf.fontSize(9).fillColor('#334155').text(agent.result.summary || 'No result recorded.');
    }
    pdf.addPage().fontSize(13).fillColor('#0f172a').text('Performance analysis');
    line('Total duration', `${snapshot.timeline.total_duration_ms || 0}ms`);
    line('Slowest agent', snapshot.agents.filter((agent) => agent.duration_ms != null).sort((left, right) => right.duration_ms - left.duration_ms)[0]?.agent_type || null);
    line('Conflicts', snapshot.conflicts.length);
    line('Immediate actions', snapshot.recommended_actions?.immediate_count || 0);
    line('Follow-up actions', snapshot.recommended_actions?.follow_up_count || 0);
    line('Programme actions', snapshot.recommended_actions?.programme_count || 0);
    pdf.addPage().fontSize(13).fillColor('#0f172a').text('Immutable audit trail');
    pdf.moveDown();
    for (const event of snapshot.audit_trail) pdf.fontSize(7).fillColor('#475569').text(`${event.timestamp} | ${event.event_type} | ${event.actor} | ${event.detail}`);
    pdf.end();
    const body = await finished;
    response.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="case-monitor-${snapshot.case_ref}.pdf"` }).send(body);
  }));

  router.get('/:id/monitor/stream', ...chain(middleware), asyncHandler(async (request, response) => {
    const clientId = String(request.query.client_id || uuidV7()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120) || uuidV7();
    const key = `${request.auth.user_id}:${request.params.id}:${clientId}`;
    const channel = channelFor(request.params.id);
    const snapshot = await withMonitorTransaction(pool, request, (client, tenantId) => loadCaseMonitorData(client, { caseId: request.params.id, tenantId }));
    if (!snapshot) throw new ApiError(404, 'NOT_FOUND');
    if (activeStreams.size >= 200) {
      const oldest = [...activeStreams.values()].sort((left, right) => left.connectedAt - right.connectedAt)[0];
      oldest.closeReason = 'connection_limit_reached';
      closeStream(oldest);
    }
    const tenantId = snapshot.tenant_id || request.auth.tenant_id;
    await registerMonitorSession(pool, request, { tenantId, caseId: request.params.id, clientId });
    response.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': request.get('origin') || '*'
    });
    response.flushHeaders?.();
    const stream = { key, channel, response, connectedAt: Date.now(), closed: false, heartbeat: null, onNotification: null, tenantId, caseId: request.params.id, clientId };
    stream.cleanup = () => { void disconnectMonitorSession(pool, request, stream); };
    stream.onNotification = (message) => {
      if (message.channel !== channel || stream.closed) return;
      let payload;
      try { payload = JSON.parse(message.payload || '{}'); } catch { payload = {}; }
      const event = eventName(payload);
      sendSse(response, event, eventData(payload));
      const nextState = payload.after_state?.state;
      if (nextState && TERMINAL_STATES.has(nextState)) {
        stream.closeReason = 'terminal_state_reached';
        stream.finalState = nextState;
        closeStream(stream);
      }
    };
    await subscribeChannel(pool, channel, stream.onNotification);
    activeStreams.set(key, stream);
    response.write('retry: 3000\n\n');
    sendSse(response, 'snapshot', snapshot);
    stream.heartbeat = setInterval(() => {
      if (!stream.closed) {
        void heartbeatMonitorSession(pool, request, stream);
        sendSse(response, 'heartbeat', { timestamp: new Date().toISOString(), case_state: snapshot.case_state, elapsed_ms: Date.now() - new Date(snapshot.submitted_at).getTime() });
      }
    }, 10000);
    request.on('close', () => closeStream(stream));
  }));

  return router;
}

function platformMonitorRouter({ middleware, pool }) {
  const router = express.Router();
  router.get('/monitor/cases', ...chain(middleware, ['SUPER_ADMIN']), middleware.requirePlatformAdmin, asyncHandler(async (request, response) => {
    const client = await pool.connect();
    try {
      await beginPlatformTransaction(client);
      const params = [];
      const filters = [];
      if (request.query.tenant_id) { params.push(request.query.tenant_id); filters.push(`c.tenant_id = $${params.length}`); }
       if (request.query.state) { params.push(String(request.query.state).toUpperCase()); filters.push(`c.state = $${params.length}`); }
      if (request.query.min_risk) { params.push(Number(request.query.min_risk)); filters.push(`COALESCE((c.unified_recommendation->>'risk_score')::numeric, 0) >= $${params.length}`); }
       if (request.query.active_only === 'true') filters.push(`c.state NOT IN ('APPROVED','BLOCKED','REJECTED','CLOSED','FAILED')`);
      const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
      const result = await client.query(
        `SELECT c.id, c.tenant_id, t.name AS tenant_name, c.case_ref, c.state, c.created_at,
                c.overall_risk, c.unified_recommendation,
                (SELECT count(*)::int FROM audit_events ae WHERE ae.case_id = c.id) AS audit_count
           FROM compliance_cases c JOIN tenants t ON t.id = c.tenant_id
           ${where}
          ORDER BY c.created_at DESC LIMIT 200`,
        params
      );
       const stats = await client.query(
         `SELECT count(*) FILTER (WHERE state NOT IN ('APPROVED','BLOCKED','REJECTED','CLOSED','FAILED'))::int AS active_now,
                 count(*) FILTER (WHERE state IN ('APPROVED','BLOCKED','REJECTED','CLOSED') AND COALESCE(decided_at, created_at)::date = CURRENT_DATE)::int AS completed_today,
                 count(*) FILTER (WHERE state = 'BLOCKED' AND COALESCE(decided_at, created_at)::date = CURRENT_DATE)::int AS blocked_today,
                 COALESCE(AVG(EXTRACT(EPOCH FROM (decided_at - created_at) * 1000)) FILTER (WHERE decided_at IS NOT NULL), 0)::bigint AS avg_completion_ms,
                 (SELECT count(*)::int FROM classification_jobs WHERE status = 'PROCESSING') AS agents_running
           FROM compliance_cases`
      ).catch(() => ({ rows: [{ active_now: 0, completed_today: 0, blocked_today: 0 }] }));
      await client.query('COMMIT');
       const cases = result.rows.map((item) => {
         const recommendation = item.unified_recommendation || {};
         const state = String(item.state || '').toUpperCase();
         const progress = state === 'SCREENING' ? 2 : ['CLASSIFICATION', 'SCREENING_REVIEW'].includes(state) ? 4 : ['ASSESSMENT', 'RISK_ASSESSMENT'].includes(state) ? 7 : ['DETERMINATION', 'PENDING_DECISION', 'AWAITING_CECO_REVIEW'].includes(state) ? 8 : ['APPROVED', 'BLOCKED', 'REJECTED', 'CLOSED', 'FAILED'].includes(state) ? 9 : 0;
         return {
           ...item,
           recommendation,
           current_agent: AGENTS[Math.min(Math.max(progress - 1, 0), AGENTS.length - 1)]?.code || null,
           agent_progress: { completed: progress, total: AGENTS.length },
           agents: AGENTS
         };
       });
       response.json({ cases, active_cases: cases.filter((item) => !TERMINAL_STATES.has(item.state)), completed_cases: cases.filter((item) => TERMINAL_STATES.has(item.state)), stats: stats.rows[0], request_id: response.locals.requestId });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }));
  return router;
}

module.exports = { monitorRouter, platformMonitorRouter };