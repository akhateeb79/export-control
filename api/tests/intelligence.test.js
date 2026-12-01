'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { PDFParse } = require('pdf-parse');
const { createPool } = require('../db');
const {
  generateIntelligenceReport,
  renderIntelligencePdf
} = require('../../src/services/intelligenceService');

function uuid() {
  return crypto.randomUUID();
}

test('INTELLIGENCE aggregates without case PII, persists a validated report, and renders PDF', async () => {
  const run = uuid();
  const tenantId = uuid();
  const userId = uuid();
  const pool = createPool({ databaseUrl: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true), set_config('app.user_role', 'COMPLIANCE_ADMIN', true)`, [tenantId]);
    await client.query(
      `INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
      [tenantId, `Intelligence Test ${run}`]
    );
    await client.query(
      `INSERT INTO users (id, tenant_id, email, role, display_name)
       VALUES ($1, $2, $3, 'COMPLIANCE_ADMIN', 'Test CECO')`,
      [userId, tenantId, `intelligence-${run}@example.test`]
    );
    await client.query('COMMIT');

    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true), set_config('app.user_role', 'COMPLIANCE_ADMIN', true)`, [tenantId]);
    let capturedInput;
    const result = await generateIntelligenceReport({
      client,
      tenantId,
      generatedBy: userId,
      config: { nodeEnv: 'development', groqApiKey: null },
      modelClient: async ({ agent, input }) => {
        assert.equal(agent.agent_code, 'INTELLIGENCE');
        capturedInput = input;
        assert.doesNotMatch(JSON.stringify(input), /Sensitive Party|private product/);
        return {
          risk_trend: 'STABLE',
          risk_trend_reasoning: 'The portfolio indicators remain within normal variation.',
          executive_summary: 'The overall compliance posture is stable.\n\nThe ICP programme health score is available and the top risk area is review capacity.\n\nThe CECO should prioritise timely case review this period.',
          top_recommendations: [
            { priority: 1, action: 'Review the CECO backlog weekly and document disposition dates.', responsible_role: 'CECO', rationale: 'This reduces unresolved review exposure.' },
            { priority: 2, action: 'Refresh classification evidence for low-confidence products.', responsible_role: 'COMPLIANCE_OFFICER', rationale: 'This improves decision traceability.' },
            { priority: 3, action: 'Confirm training records expiring this quarter.', responsible_role: 'COMPLIANCE_ADMIN', rationale: 'This prevents avoidable competency gaps.' }
          ],
          icp_commentary: 'Review BAFA criterion 4 controls and record any identified gaps.',
          period_start: '2026-06-14',
          period_end: '2026-09-11'
        };
      }
    });
    await client.query('COMMIT');

    assert.equal(result.report.risk_trend, 'STABLE');
    assert.match(result.report.report_json.executive_summary, /Decision-support disclaimer:/);
    assert.ok(capturedInput.case_outcomes);
    assert.ok(capturedInput.icp_health);

    const pdf = await renderIntelligencePdf({ report: result.report, cecoName: 'Test CECO', appointmentDate: '2026-01-01' });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    const parsedPdf = await new PDFParse({ data: pdf }).getText();
    assert.match(parsedPdf.text, /BAFA Internal Compliance Programme/);
    assert.match(parsedPdf.text, /Decision-support disclaimer:/);

    const stored = await pool.query(
      `SELECT tenant_id, risk_trend, report_json->>'executive_summary' AS summary
         FROM intelligence_reports
        WHERE id = $1`,
      [result.report.id]
    );
    assert.equal(stored.rows[0].tenant_id, tenantId);
    assert.equal(stored.rows[0].risk_trend, 'STABLE');
    assert.match(stored.rows[0].summary, /Decision-support disclaimer:/);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
});