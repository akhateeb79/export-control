'use strict';

const PDFDocument = require('pdfkit');

function text(value) {
  return value == null || value === '' ? '—' : String(value);
}

function compact(value, max = 150) {
  const result = text(value).replace(/\s+/g, ' ');
  return result.length > max ? `${result.slice(0, max - 1)}…` : result;
}

async function renderCaseRegisterPdf({ registry, analytics, tenantName, periodStart, periodEnd, generatedBy }) {
  const doc = new PDFDocument({ size: 'A4', margin: 46, bufferPages: true });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const title = (heading, subtitle) => {
    doc.fillColor('#172033').fontSize(18).text(heading);
    if (subtitle) doc.moveDown(0.3).fillColor('#536079').fontSize(9).text(subtitle);
    doc.moveDown(0.8);
  };
  const row = (label, value) => doc.fillColor('#172033').fontSize(9).text(`${label}: ${text(value)}`);
  const section = (heading) => doc.moveDown(0.6).fillColor('#172033').fontSize(11).text(heading);
  const lines = (items, size = 8) => {
    doc.fillColor('#536079').fontSize(size);
    items.forEach((item) => doc.text(compact(item), { lineBreak: true }));
  };
  const risk = analytics.risk || {};
  const decision = analytics.decision_quality || {};
  const volume = analytics.volume || {};

  title('Compliance Case Register', `${tenantName || 'Tenant'} · ${periodStart || 'All recorded cases'}${periodEnd ? ` to ${periodEnd}` : ''}`);
  row('Generated', `${new Date().toISOString()} by ${generatedBy || 'Compliance Admin'}`);
  row('Total cases', volume.total_cases || 0);
  row('Approved / blocked / pending', `${volume.approved || 0} / ${volume.blocked || 0} / ${volume.pending || 0}`);
  row('Average risk score', risk.mean == null ? null : Number(risk.mean).toFixed(1));
  row('Average decision quality', decision.mean_score == null ? null : `${Number(decision.mean_score).toFixed(1)}/100`);
  row('AI recommendation adherence', decision.adherence_rate == null ? null : `${(Number(decision.adherence_rate) * 100).toFixed(1)}%`);
  section('Risk distribution');
  lines(Object.entries(risk.distribution || {}).map(([band, count]) => `${band}: ${count} case${count === 1 ? '' : 's'}`));
  section('Key findings');
  lines([
    `${(analytics.outliers || []).length} outlier case${(analytics.outliers || []).length === 1 ? '' : 's'} identified`,
    `${Object.entries(risk.distribution || {}).filter(([band]) => ['HIGH', 'VERY_HIGH', 'CRITICAL'].includes(band)).reduce((sum, [, count]) => sum + count, 0)} cases in high or critical risk bands`,
    `SLA compliance: ${analytics.cycle_time?.sla_compliance_pct == null ? '—' : `${Number(analytics.cycle_time.sla_compliance_pct).toFixed(1)}%`}`
  ]);

  doc.addPage();
  title('Risk analysis');
  row('Portfolio mean', risk.mean == null ? null : Number(risk.mean).toFixed(1));
  row('Portfolio median', risk.median == null ? null : Number(risk.median).toFixed(1));
  section('Risk band counts');
  lines(Object.entries(risk.distribution || {}).map(([band, count]) => `${band} — ${count}`));
  section('Highest-risk cases');
  const highestRisk = [...registry.cases].sort((a, b) => Number(b.evaluation?.risk_score || 0) - Number(a.evaluation?.risk_score || 0)).slice(0, 10);
  lines(highestRisk.map((item) => `${item.case_ref} — ${item.evaluation?.risk_band || '—'} ${item.evaluation?.risk_score ?? '—'}/100 — ${item.evaluation?.outlier_list?.join(', ') || 'no outlier flag'}`));
  section('Outliers');
  lines((analytics.outliers || []).map((item) => `${item.case_ref} — ${(item.reasons || []).join(', ')}`), 7.5);

  doc.addPage();
  title('Agent performance');
  lines((analytics.agent_performance || []).map((item) => `${item.agent} — ${item.cases_run || 0} cases — average confidence ${item.avg_confidence == null ? '—' : `${(Number(item.avg_confidence) * 100).toFixed(1)}%`}`));
  section('Agent agreement');
  lines(Object.entries(analytics.agent_summary?.agreement || {}).map(([label, count]) => `${label}: ${count}`));
  section('Cases requiring conflict review');
  lines(registry.cases.filter((item) => item.evaluation?.agent_agreement === 'CONFLICT').slice(0, 20).map((item) => `${item.case_ref} — ${item.evaluation.agent_conflicts?.map((conflict) => `${conflict.agent1}/${conflict.agent2}`).join(', ') || 'conflicting signals'}`));

  doc.addPage();
  title('Decision quality analysis');
  lines(Object.entries(decision.grade_distribution || {}).map(([grade, count]) => `Grade ${grade}: ${count}`));
  section('Overrides and adherence');
  row('Recommendation adherence rate', decision.adherence_rate == null ? null : `${(Number(decision.adherence_rate) * 100).toFixed(1)}%`);
  row('Override count', decision.override_count || 0);
  row('SLA compliance', analytics.cycle_time?.sla_compliance_pct == null ? null : `${Number(analytics.cycle_time.sla_compliance_pct).toFixed(1)}%`);
  section('Cases with low decision quality');
  lines(registry.cases.filter((item) => ['D', 'F'].includes(item.evaluation?.decision_quality_grade)).slice(0, 20).map((item) => `${item.case_ref} — Grade ${item.evaluation.decision_quality_grade} (${item.evaluation.decision_quality_score}/100)`));

  doc.addPage();
  title('Case register');
  lines(registry.cases.map((item) => `${item.case_ref} | ${item.state} | ${item.destination_country || '—'} | ${item.evaluation?.risk_band || '—'} ${item.evaluation?.risk_score ?? '—'} | Grade ${item.evaluation?.decision_quality_grade || '—'} | ${item.evaluation?.agent_agreement || '—'}`), 7.5);

  doc.addPage();
  title('Compliance statement');
  lines([
    'COMPLIANCE OFFICER CERTIFICATION',
    '',
    `I certify that the records in this register represent a complete and accurate record of export compliance decisions made during the period ${periodStart || 'the recorded period'}${periodEnd ? ` to ${periodEnd}` : ''}.`,
    '',
    'All cases were processed in accordance with the organisation’s Internal Compliance Programme and applicable BAFA ICP requirements.',
    '',
    'High-risk cases requiring CECO review were identified in the portfolio analytics and evaluation records.',
    '',
    'These records are retained in accordance with the configured regulatory retention policy.',
    '',
    'CECO: ______________________________    Date: __________________',
    '',
    'This report contains computed evaluation fields derived from the underlying immutable case evidence. It does not replace the source case dossier or audit trail.'
  ], 9);

  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(index);
    doc.fontSize(7).fillColor('#65708a').text(
      `Case Register | ${tenantName || 'Tenant'} | Page ${index + 1} of ${pages.count}`,
      46, doc.page.height - 75, { width: doc.page.width - 92, align: 'center', lineBreak: false }
    );
  }
  doc.end();
  return finished;
}

module.exports = { renderCaseRegisterPdf };