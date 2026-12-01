'use strict';

const express = require('express');
const { ApiError, asyncHandler } = require('./errors');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

function notificationRouter({ middleware }) {
  const router = express.Router();
  const chain = [middleware.authenticate, middleware.resolveTenant, middleware.openTransaction];

  function tenantFilter(request) {
    return request.auth.tenant_id == null ? null : request.auth.tenant_id;
  }

  async function finish(request, response, operation) {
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

  router.get('/', ...chain, asyncHandler(async (request, response) => {
    const severityParam = String(request.query.severity || '').split(',').map((value) => value.trim().toUpperCase()).filter(Boolean);
    if (severityParam.some((severity) => !SEVERITIES.has(severity))) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['severity'] });
    const unreadOnly = String(request.query.unread_only || '').toLowerCase() === 'true';
    const page = Math.max(1, Number.parseInt(request.query.page, 10) || 1);
    const limit = Math.min(25, Math.max(1, Number.parseInt(request.query.limit, 10) || 25));
    const offset = (page - 1) * limit;
    await finish(request, response, async (client) => {
      const tenantId = tenantFilter(request);
      const params = [request.auth.user_id, tenantId, severityParam, unreadOnly, limit, offset];
      await client.query(
        `INSERT INTO notification_events (
           tenant_id, user_id, case_id, event_code, title, body, severity, metadata
         )
         SELECT c.tenant_id, u.id, c.id, 'CASE_SLA_BREACH',
                'Case SLA breached',
                c.case_ref || ' has remained in ' || c.state || ' for more than 72 hours.',
                'HIGH',
                jsonb_build_object('case_id', c.id, 'state', c.state)
           FROM compliance_cases c
           JOIN users u ON u.tenant_id = c.tenant_id
          WHERE ($1::uuid IS NULL OR c.tenant_id = $1)
            AND c.state NOT IN ('APPROVED', 'BLOCKED', 'CLOSED', 'FAILED')
            AND c.created_at < now() - interval '72 hours'
            AND u.status = 'ACTIVE'
            AND u.role = ANY($2::text[])
            AND NOT EXISTS (
              SELECT 1 FROM notification_events existing
               WHERE existing.user_id = u.id
                 AND existing.case_id = c.id
                 AND existing.event_code = 'CASE_SLA_BREACH'
                 AND existing.created_at::date = CURRENT_DATE
            )`,
        [tenantId, ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'COMPLIANCE_VIEWER']]
      );
      const rows = await client.query(
        `SELECT f.id, f.tenant_id, f.finding_type, f.severity, f.affected_count,
                f.affected_case_refs, f.recommendation, f.detail, f.agent_version_id,
                f.created_at, f.resolved_at, f.resolved_by, f.resolution_notes,
                (nr.user_id IS NOT NULL) AS is_read
           FROM icp_audit_agent_findings f
           LEFT JOIN notification_reads nr
             ON nr.finding_id = f.id AND nr.user_id = $1
          WHERE ($2::uuid IS NULL OR f.tenant_id = $2)
            AND (cardinality($3::text[]) = 0 OR f.severity = ANY($3::text[]))
            AND (NOT $4::boolean OR nr.user_id IS NULL)
          ORDER BY f.created_at DESC
          LIMIT $5 OFFSET $6`,
        params
      );
      const eventRows = await client.query(
        `SELECT e.id, e.tenant_id, e.event_code AS finding_type, e.severity,
                1 AS affected_count, '[]'::jsonb AS affected_case_refs,
                e.title AS recommendation, e.body AS detail, NULL AS agent_version_id,
                e.created_at, NULL AS resolved_at, NULL AS resolved_by,
                NULL AS resolution_notes, (e.read_at IS NOT NULL) AS is_read,
                'EVENT' AS source
           FROM notification_events e
          WHERE (e.user_id IS NULL OR e.user_id = $1)
            AND ($2::uuid IS NULL OR e.tenant_id = $2)
            AND (cardinality($3::text[]) = 0 OR e.severity = ANY($3::text[]))
            AND (NOT $4::boolean OR e.read_at IS NULL)
          ORDER BY e.created_at DESC
          LIMIT $5 OFFSET $6`,
        params
      );
      const combined = [...rows.rows, ...eventRows.rows]
        .sort((left, right) => new Date(right.created_at) - new Date(left.created_at))
        .slice(0, limit);
      const total = await client.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE nr.user_id IS NULL)::int AS total_unread
           FROM icp_audit_agent_findings f
           LEFT JOIN notification_reads nr
             ON nr.finding_id = f.id AND nr.user_id = $1
          WHERE ($2::uuid IS NULL OR f.tenant_id = $2)
            AND (cardinality($3::text[]) = 0 OR f.severity = ANY($3::text[]))`,
        [request.auth.user_id, tenantId, severityParam]
      );
      return {
        findings: combined,
        total: Number(total.rows[0]?.total || 0) + eventRows.rowCount,
        total_unread: Number(total.rows[0]?.total_unread || 0) + eventRows.rows.filter((row) => !row.is_read).length,
        page,
        limit
      };
    });
  }));

  router.post('/:findingId/read', ...chain, asyncHandler(async (request, response) => {
    if (!UUID_PATTERN.test(request.params.findingId)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['findingId'] });
    await finish(request, response, async (client) => {
      const tenantId = tenantFilter(request);
      const finding = await client.query(
        `SELECT id FROM icp_audit_agent_findings
          WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2)`,
        [request.params.findingId, tenantId]
      );
      const event = await client.query(
        `SELECT id FROM notification_events
          WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2)
            AND (user_id IS NULL OR user_id = $3)`,
        [request.params.findingId, tenantId, request.auth.user_id]
      );
      if (!finding.rows[0] && !event.rows[0]) throw new ApiError(404, 'NOT_FOUND');
      if (event.rows[0]) {
        await client.query(`UPDATE notification_events SET read_at = COALESCE(read_at, now()) WHERE id = $1`, [request.params.findingId]);
        return { success: true };
      }
      await client.query(
        `INSERT INTO notification_reads (user_id, finding_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, finding_id) DO NOTHING`,
        [request.auth.user_id, request.params.findingId]
      );
      return { success: true };
    });
  }));

  router.post('/read-all', ...chain, asyncHandler(async (request, response) => {
    await finish(request, response, async (client) => {
      const tenantId = tenantFilter(request);
      const result = await client.query(
        `INSERT INTO notification_reads (user_id, finding_id)
         SELECT $1, f.id
           FROM icp_audit_agent_findings f
          WHERE ($2::uuid IS NULL OR f.tenant_id = $2)
         ON CONFLICT (user_id, finding_id) DO NOTHING`,
        [request.auth.user_id, tenantId]
      );
      await client.query(
        `UPDATE notification_events SET read_at = COALESCE(read_at, now())
          WHERE ($1::uuid IS NULL OR tenant_id = $1) AND (user_id IS NULL OR user_id = $2)`,
        [tenantId, request.auth.user_id]
      );
      return { marked_count: result.rowCount };
    });
  }));

  return router;
}

module.exports = { notificationRouter };