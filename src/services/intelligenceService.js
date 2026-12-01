'use strict';

const PDFDocument = require('pdfkit');
const { calculateHealth } = require('../../api/icp');
const { callAIAgent, extractJson } = require('../../api/services/aiClient');

const DISCLAIMER = 'Decision-support disclaimer: This report is AI-generated decision support. The CECO and Compliance Officer are solely responsible for all compliance decisions and regulatory submissions.';
const RISK_TRENDS = new Set(['IMPROVING', 'STABLE', 'DETERIORATING']);
const RESPONSIBLE_ROLES = new Set(['CECO', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN']);

function providerError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function parseAgentJson(text) {
  try {
    return extractJson(text);
  } catch {
    throw providerError('MODEL_OUTPUT_INVALID', 'Model output was not valid JSON');
  }
}

function pct(numerator, denominator) {
  return denominator ? Number((100 * numerator / denominator).toFixed(2)) : 0;
}

function dateOnly(value) {
  return new Date(value).toISOString().slice(0, 10);
}

async function aggregatePortfolio(client, tenantId, periodStart, periodEnd) {
  const [outcomes, screening, confidence, exceptions, currentHealth, historicalHealth,
    correctiveActions, backlog, training, destinations, products, agent] = await Promise.all([
    client.query(
      `WITH counts AS (
         SELECT CASE
           WHEN state = 'APPROVED' THEN 'approved'
           WHEN state IN ('BLOCKED', 'REJECTED') THEN 'blocked'
           ELSE 'pending'
         END AS outcome, count(*)::int AS count
           FROM compliance_cases
          WHERE tenant_id = $1 AND created_at >= $2::date AND created_at < ($3::date + 1)
          GROUP BY 1
       )
       SELECT outcome, count, round(100.0 * count / NULLIF(sum(count) OVER (), 0), 2) AS percentage
         FROM counts ORDER BY outcome`,
      [tenantId, periodStart, periodEnd]
    ),
    client.query(
      `SELECT window_days,
              count(DISTINCT sr.case_id)::int AS screened_cases,
              count(DISTINCT sr.case_id) FILTER (WHERE sr.status IN ('POSSIBLE_HIT', 'CONFIRMED_HIT'))::int AS hit_cases
         FROM (VALUES (30), (60), (90)) AS windows(window_days)
         LEFT JOIN screening_results sr
           ON sr.tenant_id = $1
          AND sr.screened_at >= now() - (windows.window_days || ' days')::interval
        GROUP BY window_days ORDER BY window_days`,
      [tenantId]
    ),
    client.query(
      `SELECT window_days, round(avg(cr.confidence), 2) AS average_confidence, count(cr.id)::int AS result_count
         FROM (VALUES (30), (60), (90)) AS windows(window_days)
         LEFT JOIN classification_results cr
           ON cr.tenant_id = $1
          AND cr.created_at >= now() - (windows.window_days || ' days')::interval
          AND cr.status IN ('CLASSIFIED', 'EAR99')
        GROUP BY window_days ORDER BY window_days`,
      [tenantId]
    ),
    client.query(
      `SELECT COALESCE(ld.exception_code, 'NONE') AS exception_code,
              count(*)::int AS total_count,
              count(*) FILTER (WHERE c.created_at >= now() - interval '30 days')::int AS last_30_days,
              count(*) FILTER (WHERE c.created_at >= now() - interval '90 days')::int AS last_90_days
         FROM licence_determinations ld
         JOIN compliance_cases c ON c.tenant_id = ld.tenant_id AND c.id = ld.case_id
        WHERE ld.tenant_id = $1
        GROUP BY 1 ORDER BY total_count DESC`,
      [tenantId]
    ),
    calculateHealth(client, tenantId),
    client.query(
      `SELECT after_state->'icp_health_snapshot' AS snapshot
         FROM audit_events
        WHERE tenant_id = $1
          AND event_type = 'AUDIT_MONITOR_RUN'
          AND occurred_at <= $2::date
          AND after_state ? 'icp_health_snapshot'
        ORDER BY occurred_at ASC
        LIMIT 1`,
      [tenantId, periodStart]
    ),
    client.query(
      `SELECT severity, count(*)::int AS count
         FROM icp_corrective_actions
        WHERE tenant_id = $1 AND status IN ('OPEN', 'IN_PROGRESS')
        GROUP BY severity ORDER BY severity`,
      [tenantId]
    ),
    client.query(
      `WITH entered AS (
         SELECT case_id, min(occurred_at) AS entered_at
           FROM audit_events
          WHERE tenant_id = $1
            AND after_state->>'state' = 'AWAITING_CECO_REVIEW'
          GROUP BY case_id
       ),
       resolved AS (
         SELECT e.case_id, e.entered_at, min(a.occurred_at) AS resolved_at
           FROM entered e
           JOIN audit_events a ON a.tenant_id = $1 AND a.case_id = e.case_id
            AND a.occurred_at > e.entered_at
            AND COALESCE(a.after_state->>'state', '') <> 'AWAITING_CECO_REVIEW'
          GROUP BY e.case_id, e.entered_at
       )
       SELECT count(*) FILTER (WHERE resolved_at IS NULL)::int AS open_backlog,
              round(avg(EXTRACT(epoch FROM (resolved_at - entered_at)) / 3600.0)
                FILTER (WHERE resolved_at IS NOT NULL), 2) AS average_resolution_hours
         FROM resolved`,
      [tenantId]
    ),
    client.query(
      `SELECT count(*)::int AS expiring_next_90_days
         FROM icp_training_records
        WHERE tenant_id = $1
          AND expiry_date >= CURRENT_DATE
          AND expiry_date <= CURRENT_DATE + 90`,
      [tenantId]
    ),
    client.query(
      `SELECT c.destination_country AS country_code, count(*)::int AS case_count
         FROM compliance_cases c
        WHERE c.tenant_id = $1 AND c.created_at >= $2::date AND c.created_at < ($3::date + 1)
        GROUP BY c.destination_country ORDER BY case_count DESC, country_code LIMIT 3`,
      [tenantId, periodStart, periodEnd]
    ),
    client.query(
      `SELECT COALESCE(NULLIF(split_part(cr.eccn, '.', 1), ''), 'EAR99') AS eccn_prefix,
              count(DISTINCT cp.case_id)::int AS case_count
         FROM case_products cp
         JOIN classification_results cr
           ON cr.tenant_id = cp.tenant_id AND cr.product_id = cp.product_id AND cr.case_id = cp.case_id
        WHERE cp.tenant_id = $1 AND cp.created_at >= $2::date AND cp.created_at < ($3::date + 1)
        GROUP BY 1 ORDER BY case_count DESC, eccn_prefix LIMIT 3`,
      [tenantId, periodStart, periodEnd]
    ),
    client.query(
      `SELECT id, agent_code, version_label, model_id, system_prompt, max_tokens, timeout_seconds
         FROM agent_versions
        WHERE agent_code = 'INTELLIGENCE' AND status = 'PUBLISHED'
        ORDER BY published_at DESC NULLS LAST
        LIMIT 1`
    )
  ]);

  if (!agent.rows[0]) throw providerError('AGENT_CONFIGURATION_UNAVAILABLE', 'INTELLIGENCE agent is not published');
  const health = currentHealth || { overallHealth: 0, criteria: {} };
  const snapshot = historicalHealth.rows[0]?.snapshot || null;
  const screeningWindows = screening.rows.map((row) => ({
    days: row.window_days,
    screened_cases: row.screened_cases,
    hit_cases: row.hit_cases,
    hit_rate: pct(Number(row.hit_cases), Number(row.screened_cases))
  }));
  const confidenceWindows = confidence.rows.map((row) => ({
    days: row.window_days,
    result_count: row.result_count,
    average_confidence: row.average_confidence == null ? null : Number(row.average_confidence)
  }));

  return {
    agent: agent.rows[0],
    input: {
      period_start: periodStart,
      period_end: periodEnd,
      case_outcomes: outcomes.rows,
      screening_hit_rates: screeningWindows,
      classification_confidence: confidenceWindows,
      licence_exception_usage: exceptions.rows,
      icp_health: {
        current: { overall_score: health.overallHealth, criteria: health.criteria },
        ninety_days_ago: snapshot
      },
      open_corrective_actions: correctiveActions.rows,
      ceco_review_backlog: backlog.rows[0] || { open_backlog: 0, average_resolution_hours: null },
      training_expiry_next_90_days: Number(training.rows[0]?.expiring_next_90_days || 0),
      top_destination_countries: destinations.rows,
      top_product_categories: products.rows
    }
  };
}

function validateReport(raw, periodStart, periodEnd) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw providerError('MODEL_OUTPUT_INVALID', 'INTELLIGENCE output must be a JSON object');
  }
  const report = { ...raw };
  if (!RISK_TRENDS.has(report.risk_trend)) throw providerError('MODEL_OUTPUT_INVALID', 'Invalid INTELLIGENCE risk trend');
  if (!String(report.risk_trend_reasoning || '').trim()) throw providerError('MODEL_OUTPUT_INVALID', 'Missing risk trend reasoning');
  if (!String(report.executive_summary || '').trim()) throw providerError('MODEL_OUTPUT_INVALID', 'Missing executive summary');
  if (!Array.isArray(report.top_recommendations) || report.top_recommendations.length !== 3) {
    throw providerError('MODEL_OUTPUT_INVALID', 'INTELLIGENCE requires exactly three recommendations');
  }
  report.top_recommendations = report.top_recommendations.map((recommendation, index) => {
    if (Number(recommendation.priority) !== index + 1
      || !String(recommendation.action || '').trim()
      || !RESPONSIBLE_ROLES.has(recommendation.responsible_role)
      || !String(recommendation.rationale || '').trim()) {
      throw providerError('MODEL_OUTPUT_INVALID', `Invalid recommendation ${index + 1}`);
    }
    return {
      priority: index + 1,
      action: String(recommendation.action).trim(),
      responsible_role: recommendation.responsible_role,
      rationale: String(recommendation.rationale).trim()
    };
  });
  if (!String(report.icp_commentary || '').trim()) throw providerError('MODEL_OUTPUT_INVALID', 'Missing ICP commentary');
  report.period_start = dateOnly(report.period_start || periodStart);
  report.period_end = dateOnly(report.period_end || periodEnd);
  if (!report.executive_summary.includes(DISCLAIMER)) report.executive_summary = `${report.executive_summary.trim()}\n\n${DISCLAIMER}`;
  return report;
}

async function generateIntelligenceReport({
  client,
  tenantId,
  generatedBy,
  config = {},
  modelClient
}) {
  const periodEnd = dateOnly(new Date());
  const periodStart = dateOnly(new Date(Date.now() - (89 * 24 * 60 * 60 * 1000)));
  const aggregate = await aggregatePortfolio(client, tenantId, periodStart, periodEnd);
  const rawOutput = modelClient
    ? await modelClient({ agent: aggregate.agent, input: aggregate.input })
    : parseAgentJson((await callAIAgent({
      systemPrompt: aggregate.agent.system_prompt,
      userPrompt: JSON.stringify(aggregate.input),
      maxTokens: aggregate.agent.max_tokens,
      model: aggregate.agent.model_id,
      timeoutSeconds: aggregate.agent.timeout_seconds,
      config
    })).text);
  const report = validateReport(rawOutput, periodStart, periodEnd);
  const inserted = await client.query(
    `INSERT INTO intelligence_reports (
       tenant_id, period_start, period_end, risk_trend, report_json,
       agent_version_id, generated_by
     ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
     RETURNING id, tenant_id, period_start, period_end, risk_trend,
               report_json, agent_version_id, generated_by, generated_at, pdf_path`,
    [tenantId, report.period_start, report.period_end, report.risk_trend,
      JSON.stringify(report), aggregate.agent.id, generatedBy]
  );
  return { report: inserted.rows[0], aggregate: aggregate.input };
}

function renderIntelligencePdf({
  report,
  tenantName = 'Tenant',
  cecoName = 'Chief Export Control Officer',
  appointmentDate = '—'
}) {
  const document = new PDFDocument({ margin: 54, bufferPages: true });
  const buffers = [];
  document.on('data', (chunk) => buffers.push(chunk));
  const done = new Promise((resolve) => document.on('end', () => resolve(Buffer.concat(buffers))));
  const body = report.report_json || report;
  document.fontSize(24).fillColor('#172033').text('BAFA Internal Compliance Programme Report', { align: 'center' });
  document.moveDown(2).fontSize(11).fillColor('#43506a');
  document.text(`CECO: ${cecoName}`);
  document.text(`Appointment date: ${appointmentDate}`);
  document.text(`Period covered: ${body.period_start} to ${body.period_end}`);
  document.text(`Risk trend: ${body.risk_trend}`);
  document.moveDown(2).fontSize(14).fillColor('#172033').text('Executive summary');
  document.moveDown(0.5).fontSize(10).text(body.executive_summary);
  document.moveDown(1).fontSize(14).text('Top recommendations');
  for (const recommendation of body.top_recommendations || []) {
    document.moveDown(0.5).fontSize(11).text(`${recommendation.priority}. ${recommendation.action}`);
    document.fontSize(9).fillColor('#43506a').text(`${recommendation.responsible_role} — ${recommendation.rationale}`);
    document.fillColor('#172033');
  }
  document.moveDown(1).fontSize(14).text('ICP commentary');
  document.moveDown(0.5).fontSize(10).text(body.icp_commentary);
  const pages = document.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    document.switchToPage(index);
    document.fontSize(7).fillColor('#65708a')
      .text(`BAFA ICP Report | ${tenantName} | CECO: ${cecoName} | ${new Date().toISOString().slice(0, 10)}`,
        54, document.page.height - 55, { width: document.page.width - 108, align: 'center' });
    document.fontSize(7).text(DISCLAIMER, 54, document.page.height - 38, {
      width: document.page.width - 108,
      align: 'center'
    });
  }
  document.end();
  return done;
}

async function fetchLatest(client, tenantId) {
  const result = await client.query(
    `SELECT ir.*, COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS generated_by_name
       FROM intelligence_reports ir
       JOIN users u ON u.id = ir.generated_by
      WHERE ir.tenant_id = $1
      ORDER BY ir.generated_at DESC
      LIMIT 1`,
    [tenantId]
  );
  return result.rows[0] || null;
}

async function fetchHistory(client, tenantId) {
  const result = await client.query(
    `SELECT id, generated_at, period_start, period_end, risk_trend, pdf_path
       FROM intelligence_reports
      WHERE tenant_id = $1
      ORDER BY generated_at DESC`,
    [tenantId]
  );
  return result.rows;
}

async function fetchById(client, tenantId, reportId) {
  const result = await client.query(
    `SELECT ir.*, COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS generated_by_name
       FROM intelligence_reports ir
       JOIN users u ON u.id = ir.generated_by
      WHERE ir.tenant_id = $1 AND ir.id = $2`,
    [tenantId, reportId]
  );
  return result.rows[0] || null;
}

module.exports = {
  DISCLAIMER,
  aggregatePortfolio,
  fetchHistory,
  fetchById,
  fetchLatest,
  generateIntelligenceReport,
  renderIntelligencePdf,
  validateReport
};