'use strict';

const express = require('express');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');
const {
  fetchHistory,
  fetchById,
  fetchLatest,
  generateIntelligenceReport,
  renderIntelligencePdf
} = require('../src/services/intelligenceService');

const ADMIN_ROLE = ['COMPLIANCE_ADMIN'];

function intelligenceRouter({ middleware, config, pool, modelClient }) {
  const router = express.Router();
  const chain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.requireRoles(ADMIN_ROLE),
    middleware.openTransaction
  ];

  async function setRoleContext(request, response, next) {
    await response.locals.dbClient.query(`SELECT set_config('app.user_role', $1, true)`, [request.auth.role]);
    next();
  }

  async function complete(request, response, body, status = 200) {
    const client = response.locals.dbClient;
    try {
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

  router.get('/latest', ...chain, setRoleContext, asyncHandler(async (request, response) => {
    const report = await fetchLatest(response.locals.dbClient, request.auth.tenant_id);
    await complete(request, response, { report });
  }));

  router.get('/history', ...chain, setRoleContext, asyncHandler(async (request, response) => {
    const reports = await fetchHistory(response.locals.dbClient, request.auth.tenant_id);
    await complete(request, response, { reports });
  }));

  router.post('/generate', ...chain, setRoleContext, asyncHandler(async (request, response) => {
    const client = response.locals.dbClient;
    const generated = await client.query(
      `SELECT count(*)::int AS count
         FROM intelligence_reports
        WHERE tenant_id = $1 AND generated_at >= date_trunc('day', now())`,
      [request.auth.tenant_id]
    );
    if (generated.rows[0].count >= 4) throw new ApiError(429, 'INTELLIGENCE_DAILY_LIMIT_REACHED');
    const result = await generateIntelligenceReport({
      client,
      tenantId: request.auth.tenant_id,
      generatedBy: request.auth.user_id,
      config,
      modelClient
    });
    await writeAudit(client, {
      tenantId: request.auth.tenant_id,
      actorType: 'USER',
      actorId: request.auth.user_id,
      eventType: 'INTELLIGENCE_REPORT_GENERATED',
      afterState: {
        report_id: result.report.id,
        period_start: result.report.period_start,
        period_end: result.report.period_end,
        risk_trend: result.report.risk_trend
      },
      rationale: 'Compliance Administrator generated a 90-day aggregated intelligence report.'
    });
    await complete(request, response, { report: result.report }, 201);
  }));

  router.get('/:id', ...chain, setRoleContext, asyncHandler(async (request, response) => {
    const report = await fetchById(response.locals.dbClient, request.auth.tenant_id, request.params.id);
    if (!report) throw new ApiError(404, 'NOT_FOUND');
    await complete(request, response, { report });
  }));

  router.get('/:id/pdf', ...chain, setRoleContext, asyncHandler(async (request, response) => {
    const client = response.locals.dbClient;
    const result = await client.query(
      `SELECT ir.*, t.name AS tenant_name,
               COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS generated_by_name,
              p.ceco_name, p.appointment_date
         FROM intelligence_reports ir
          JOIN tenants t ON t.id = ir.tenant_id
         JOIN users u ON u.id = ir.generated_by
         LEFT JOIN icp_programme p ON p.tenant_id = ir.tenant_id
        WHERE ir.id = $1 AND ir.tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const report = result.rows[0];
    const pdf = await renderIntelligencePdf({
      report,
      tenantName: report.tenant_name,
      cecoName: report.ceco_name || 'Chief Export Control Officer',
      appointmentDate: report.appointment_date || '—'
    });
    await client.query(
      `UPDATE intelligence_reports
          SET pdf_path = $1
        WHERE id = $2 AND tenant_id = $3`,
      [`generated:intelligence/${report.id}.pdf`, report.id, request.auth.tenant_id]
    );
    await writeAudit(client, {
      tenantId: request.auth.tenant_id,
      actorType: 'USER',
      actorId: request.auth.user_id,
      eventType: 'INTELLIGENCE_REPORT_EXPORTED',
      afterState: { report_id: report.id, pdf_path: `generated:intelligence/${report.id}.pdf` },
      rationale: 'Compliance Administrator exported an intelligence report PDF.'
    });
    await client.query('COMMIT');
    client.release();
    response.locals.dbClient = null;
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="intelligence-report-${report.period_end}.pdf"`
    });
    response.send(pdf);
  }));

  return router;
}

module.exports = { intelligenceRouter };