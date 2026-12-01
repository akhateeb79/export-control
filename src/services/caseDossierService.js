'use strict';

const PDFDocument = require('pdfkit');

const DISCLAIMER = 'AI-assisted compliance platform output. The Compliance Officer and CECO are solely responsible for all compliance decisions.';

function value(input) {
  return input == null || input === '' ? '—' : String(input);
}

function compact(input, max = 180) {
  const text = value(input).replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function loadCaseDossier(client, { tenantId, caseId }) {
  const [caseResult, parties, products, screenings, classifications, assessments, determination, ceco, audit] = await Promise.all([
    client.query(
      `SELECT c.*, t.name AS tenant_name,
              COALESCE(NULLIF(to_jsonb(decider)->>'display_name', ''), decider.email) AS decider_name,
              COALESCE(NULLIF(to_jsonb(ceco_user)->>'display_name', ''), ceco_user.email) AS ceco_name
         FROM compliance_cases c
         JOIN tenants t ON t.id = c.tenant_id
         LEFT JOIN users decider ON decider.id = c.decided_by
         LEFT JOIN users ceco_user ON ceco_user.id = c.ceco_reviewed_by
        WHERE c.id = $1 AND c.tenant_id = $2`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT p.legal_name, cp.party_role, p.country_code
         FROM case_parties cp
         JOIN parties p ON p.id = cp.party_id AND p.tenant_id = cp.tenant_id
        WHERE cp.case_id = $1 AND cp.tenant_id = $2
        ORDER BY cp.party_role, p.legal_name`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT cp.product_snapshot, p.part_number, p.name, p.description,
              p.origin_country, p.us_content_pct
         FROM case_products cp
         JOIN products p ON p.id = cp.product_id AND p.tenant_id = cp.tenant_id
        WHERE cp.case_id = $1 AND cp.tenant_id = $2
        ORDER BY cp.created_at, cp.id`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT sr.*, ls.name AS list_name, ls.authority,
              lv.fetched_at AS list_sync_date,
              av.version_label AS agent_version,
              sen.raw_name AS matched_entity_name,
              se.source_ref AS matched_entry_reference
         FROM screening_results sr
         JOIN list_sources ls ON ls.code = sr.source_code
         JOIN list_versions lv ON lv.id = sr.list_version_id
         LEFT JOIN sanctions_entries se ON se.id = sr.matched_entry_id
         LEFT JOIN sanctions_entry_names sen
           ON sen.entry_id = se.id AND sen.name_type = 'PRIMARY'
         LEFT JOIN LATERAL (
           SELECT av.version_label
             FROM agent_versions av
            WHERE av.agent_code = 'SANCTIONS' AND av.status = 'PUBLISHED'
            ORDER BY av.published_at DESC NULLS LAST
            LIMIT 1
         ) av ON TRUE
        WHERE sr.case_id = $1 AND sr.tenant_id = $2
        ORDER BY sr.screened_at, sr.source_code, sr.id`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT cr.*, av.version_label AS agent_version
         FROM classification_results cr
         JOIN agent_versions av ON av.id = cr.agent_version_id
        WHERE cr.case_id = $1 AND cr.tenant_id = $2
        ORDER BY cr.created_at DESC, cr.id`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT ar.*, av.version_label AS agent_version
         FROM assessment_results ar
         JOIN agent_versions av ON av.id = ar.agent_version_id
        WHERE ar.case_id = $1 AND ar.tenant_id = $2
        ORDER BY CASE ar.assessment_type WHEN 'END_USER' THEN 1 WHEN 'END_USE' THEN 2 ELSE 3 END`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT ld.*, av.version_label AS agent_version,
              COALESCE(jsonb_agg(
                jsonb_build_object(
                  'status', lce.status,
                  'evidence', lce.evidence,
                  'condition_text', lec.condition_text
                ) ORDER BY lec.sequence
              ) FILTER (WHERE lce.id IS NOT NULL), '[]'::jsonb) AS condition_evaluations
         FROM licence_determinations ld
         JOIN agent_versions av ON av.id = ld.agent_version_id
         LEFT JOIN licence_condition_evaluations lce ON lce.determination_id = ld.id
         LEFT JOIN licence_exception_conditions lec ON lec.id = lce.condition_id
        WHERE ld.case_id = $1 AND ld.tenant_id = $2
        GROUP BY ld.id, av.version_label
        ORDER BY ld.id DESC
        LIMIT 1`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT p.ceco_name, c.ceco_reviewed_at, c.ceco_review_notes,
              c.ceco_review_required
         FROM compliance_cases c
         LEFT JOIN icp_programme p ON p.tenant_id = c.tenant_id
        WHERE c.id = $1 AND c.tenant_id = $2`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT ae.sequence_no, ae.event_type, ae.actor_type, ae.actor_id,
              ae.before_state, ae.after_state, ae.rationale, ae.occurred_at,
              COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS actor_name,
              av.version_label AS agent_version
         FROM audit_events ae
         LEFT JOIN users u ON u.id = ae.actor_id
         LEFT JOIN agent_versions av ON av.id = ae.agent_version_id
        WHERE ae.case_id = $1 AND ae.tenant_id = $2
        ORDER BY ae.occurred_at, ae.sequence_no`,
      [caseId, tenantId]
    )
  ]);
  if (!caseResult.rows[0]) return null;
  const createdAudit = audit.rows.find((row) => row.event_type === 'CASE_CREATED');
  return {
    case: caseResult.rows[0],
    submitted_by: createdAudit?.actor_name || null,
    submitted_at: createdAudit?.occurred_at || caseResult.rows[0].created_at,
    parties: parties.rows,
    products: products.rows,
    screenings: screenings.rows,
    classifications: classifications.rows,
    assessments: assessments.rows,
    determination: determination.rows[0] || null,
    ceco: ceco.rows[0] || null,
    audit_events: audit.rows
  };
}

async function renderCaseDossierPdf({ dossier, generatedBy }) {
  const doc = new PDFDocument({ size: 'A4', margin: 46, bufferPages: true });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const record = dossier.case;
  const title = (text, subtitle) => {
    doc.fillColor('#172033').fontSize(18).text(text);
    if (subtitle) doc.moveDown(0.35).fillColor('#536079').fontSize(9).text(subtitle);
    doc.moveDown(0.8);
  };
  const row = (label, content) => doc.fillColor('#172033').fontSize(9).text(`${label}: ${value(content)}`);
  const section = (label) => doc.moveDown(0.7).fillColor('#172033').fontSize(11).text(label);
  const lines = (items, size = 8) => {
    doc.fillColor('#536079').fontSize(size);
    for (const item of items) doc.text(compact(item, 210), { lineBreak: true });
  };
  const badge = () => doc.fillColor('#9b1c31').fontSize(8).text('AI-ASSISTED OUTPUT — CECO / COMPLIANCE OFFICER REVIEW REQUIRED');

  title('Transaction Compliance Dossier', 'Regulator-facing transaction record');
  doc.fillColor('#172033').fontSize(24).text(record.case_ref);
  doc.moveDown(1);
  row('Tenant', record.tenant_name);
  row('Generated', `${new Date().toISOString()} by ${generatedBy || 'Compliance Officer'}`);
  row('Status', record.state);
  doc.moveDown(1.5).fillColor('#9b1c31').fontSize(11).text('CONFIDENTIAL — Retain for minimum 5 years per AWV §22(3)');

  doc.addPage();
  title('Transaction details');
  row('Submitted by', dossier.submitted_by);
  row('Submitted at', dossier.submitted_at);
  row('Destination country', record.destination_country);
  row('Declared end use', record.declared_end_use || record.stated_end_use);
  row('Quantity', record.quantity);
  row('Value', record.transaction_value || record.value);
  section('Parties');
  lines(dossier.parties.map((party) => `${party.party_role} — ${party.legal_name} — ${party.country_code || '—'}`));
  section('Products');
  lines(dossier.products.map((product) => `${product.name} (${product.part_number || 'no part number'}) — ${product.description}`));
  const firstClassification = dossier.classifications[0];
  row('ECCN', firstClassification?.eccn || (firstClassification?.is_ear99 ? 'EAR99' : null));

  doc.addPage();
  title('Screening result');
  row('Sources screened', dossier.screenings.map((screening) => screening.source_code).filter((code, index, all) => all.indexOf(code) === index).join(', '));
  lines(dossier.screenings.map((screening) =>
    `${screening.source_code} — ${screening.status === 'CLEAR' ? 'CLEAR' : 'HIT'} — score ${screening.top_score} — ${screening.matched_entity_name || 'no matched entity'} — entry ${screening.matched_entry_reference || '—'} — ${screening.screened_at}`
  ));
  row('Agent version', dossier.screenings[0]?.agent_version);
  row('Latest screening timestamp', dossier.screenings.at(-1)?.screened_at);
  badge();

  doc.addPage();
  title('Classification result');
  for (const classification of dossier.classifications) {
    row('ECCN', classification.eccn || (classification.is_ear99 ? 'EAR99' : '—'));
    row('Confidence', classification.confidence == null ? null : `${classification.confidence}%`);
    row('Agent version', classification.agent_version);
    row('Timestamp', classification.completed_at || classification.created_at);
    section('Reasoning summary');
    lines([classification.reasoning]);
  }
  badge();

  doc.addPage();
  title('Assessments');
  for (const assessment of dossier.assessments) {
    section(`${assessment.assessment_type} assessment`);
    row('Result / score', assessment.score);
    row('Confidence', assessment.signals?.confidence || assessment.score);
    row('Agent version', assessment.agent_version);
    row('Requires review', assessment.requires_review ? 'YES' : 'NO');
    lines([assessment.reasoning, assessment.regulatory_basis]);
  }
  badge();

  doc.addPage();
  title('Licence determination');
  row('Outcome', dossier.determination?.outcome);
  row('Applicable exception', dossier.determination?.exception_code);
  row('Required authority', dossier.determination?.required_authority);
  row('Agent version', dossier.determination?.agent_version);
  section('Reasoning summary');
  lines([dossier.determination?.reasoning, dossier.determination?.regulatory_basis]);
  section('Document evidence');
  lines((dossier.determination?.condition_evaluations || []).map((item) => `${item.status} — ${item.condition_text} — ${item.evidence || 'No evidence reference'}`));
  badge();

  doc.addPage();
  title('Decision record');
  row('Unified recommendation', record.unified_recommendation?.recommendation || record.unified_recommendation?.decision);
  row('Recommendation risk', record.unified_recommendation?.risk_level || record.overall_risk);
  row('CECO', dossier.ceco?.ceco_name);
  row('CECO review date', record.ceco_reviewed_at);
  row('CECO notes', record.ceco_review_notes);
  row('Officer', record.decider_name);
  row('Officer decision', record.decided_by ? (record.state === 'APPROVED' ? 'APPROVE' : record.state) : null);
  row('Decision notes', record.decision_rationale);
  row('Decision timestamp', record.decided_at);
  row('Final case state', record.state);

  if (dossier.evaluation) {
    doc.addPage();
    title('Case evaluation summary', 'Computed from the recorded compliance evidence');
    const evaluation = dossier.evaluation;
    row('Risk band', `${evaluation.risk_band || '—'} (${evaluation.risk_score == null ? '—' : `${evaluation.risk_score}/100`})`);
    row('Risk percentile', evaluation.risk_percentile == null ? null : `Higher risk than ${evaluation.risk_percentile}% of the portfolio`);
    row('Risk versus portfolio average', evaluation.risk_vs_avg == null ? null : `${evaluation.risk_vs_avg >= 0 ? '+' : ''}${evaluation.risk_vs_avg}`);
    row('Decision quality', `${evaluation.decision_quality_score}/100 — Grade ${evaluation.decision_quality_grade}`);
    row('Agent agreement', `${evaluation.agent_agreement_score == null ? '—' : `${evaluation.agent_agreement_score}/100`} — ${evaluation.agent_agreement || '—'}`);
    row('Compliance completeness', `${evaluation.compliance_completeness}/100`);
    row('AI recommendation followed', evaluation.recommendation_adherence == null ? 'Pending' : evaluation.recommendation_adherence ? 'YES' : 'NO');
    section('Decision quality breakdown');
    lines(Object.entries(evaluation.decision_quality_breakdown || {}).map(([key, item]) => `${item.pass ? 'PASS' : 'REVIEW'} — ${key.replaceAll('_', ' ')} — ${item.score}/${item.max} — ${item.detail}`));
    section('Agent signals');
    lines((evaluation.agent_signals || []).map((agent) => `${agent.agent} — ${agent.risk_signal} — ${agent.confidence == null ? 'confidence unavailable' : `${Math.round(agent.confidence * 100)}%`}${agent.detail ? ` — ${agent.detail}` : ''}`));
    if ((evaluation.outlier_list || []).length) {
      section('Outlier flags');
      lines(evaluation.outlier_list);
    }
    badge();
  }

  doc.addPage();
  title('Audit trail', 'Complete chronological evidence for this case');
  doc.fillColor('#536079').fontSize(6.5);
  for (const event of dossier.audit_events) {
    const detail = event.rationale || JSON.stringify(event.after_state || {});
    doc.text(`${event.occurred_at} | ${event.event_type} | ${event.actor_name || event.actor_type} | ${compact(detail, 175)}`, { lineBreak: true });
  }
  doc.moveDown(1).fillColor('#172033').fontSize(9).text('This audit trail is immutable and append-only.');

  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(index);
    doc.fontSize(7).fillColor('#65708a').text(
      `Transaction Dossier | Case ${record.case_ref} | ${record.tenant_name} | ${new Date().toISOString().slice(0, 10)} | Page ${index + 1} of ${pages.count}`,
      46, doc.page.height - 75, { width: doc.page.width - 92, align: 'center', lineBreak: false }
    );
    doc.fontSize(5.5).fillColor('#65708a').text(DISCLAIMER, 46, doc.page.height - 62, {
      width: doc.page.width - 92, align: 'center', lineBreak: false
    });
  }
  doc.end();
  return finished;
}

module.exports = { DISCLAIMER, loadCaseDossier, renderCaseDossierPdf };