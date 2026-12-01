'use strict';

const { beginTenantTransaction } = require('../../api/db');
const { evaluateCases } = require('./caseEvaluationService');

const TERMINAL_STATES = new Set(['APPROVED', 'BLOCKED', 'REJECTED', 'CLOSED', 'FAILED']);
const ROLE_PRIORITY = ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'SUPER_ADMIN'];

function asJson(value, fallback = {}) {
  if (value && typeof value === 'object') return value;
  if (value == null) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function number(value, fallback = null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function riskScore(record) {
  const recommendation = asJson(record.unified_recommendation);
  const direct = number(recommendation.risk_score ?? record.risk_score);
  if (direct != null) return Math.max(0, Math.min(100, direct));
  return {
    LOW: 25, MEDIUM: 50, HIGH: 75, VERY_HIGH: 88, CRITICAL: 100, BLOCKED: 100
  }[String(record.overall_risk || '').toUpperCase()] ?? 0;
}

function normalisedConfidence(value) {
  const parsed = number(value);
  if (parsed == null) return null;
  return parsed > 1 ? parsed / 100 : parsed;
}

function hoursSince(value) {
  if (!value) return 0;
  return Math.max(0, (Date.now() - new Date(value).getTime()) / 36e5);
}

function dateAfterHours(hours) {
  if (hours == null) return null;
  return new Date(Date.now() + Math.max(0, Number(hours)) * 36e5);
}

function action({
  rule, urgency, category, title, description, responsibleRole,
  deadlineHours, caseId = null, triggerData = {}, criterion = null,
  autoCreate = false
}) {
  return {
    case_id: caseId,
    urgency,
    category,
    title,
    description,
    responsible_role: responsibleRole,
    deadline_hours: deadlineHours,
    deadline_at: dateAfterHours(deadlineHours),
    trigger_rule: rule,
    trigger_data: triggerData,
    icp_criterion: criterion,
    auto_create_corrective_action: autoCreate,
    generated_by_rule: rule
  };
}

async function upsertAction(client, tenantId, candidate) {
  const existing = await client.query(
    `SELECT *
       FROM case_recommended_actions
      WHERE tenant_id = $1
        AND case_id IS NOT DISTINCT FROM $2
        AND generated_by_rule = $3
      LIMIT 1
      FOR UPDATE`,
    [tenantId, candidate.case_id, candidate.generated_by_rule]
  );
  if (existing.rows[0]) {
    const current = existing.rows[0];
    if (['RESOLVED', 'DISMISSED', 'AUTO_CREATED_ICP'].includes(current.status)) {
      return { ...current, generated: false };
    }
    const updated = await client.query(
      `UPDATE case_recommended_actions
          SET urgency = $4, category = $5, title = $6, description = $7,
              responsible_role = $8, deadline_hours = $9, deadline_at = $10,
              trigger_rule = $11, trigger_data = $12::jsonb,
              icp_criterion = $13, auto_create_corrective_action = $14,
              generated_at = now()
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [
        current.id, tenantId, candidate.case_id, candidate.urgency, candidate.category,
        candidate.title, candidate.description, candidate.responsible_role,
        candidate.deadline_hours, candidate.deadline_at, candidate.trigger_rule,
        JSON.stringify(candidate.trigger_data || {}), candidate.icp_criterion,
        candidate.auto_create_corrective_action
      ]
    );
    return { ...updated.rows[0], generated: false };
  }
  const inserted = await client.query(
    `INSERT INTO case_recommended_actions (
       tenant_id, case_id, urgency, category, title, description,
       responsible_role, deadline_hours, deadline_at, trigger_rule,
       trigger_data, icp_criterion, auto_create_corrective_action,
       generated_by_rule
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14)
     RETURNING *`,
    [
      tenantId, candidate.case_id, candidate.urgency, candidate.category,
      candidate.title, candidate.description, candidate.responsible_role,
      candidate.deadline_hours, candidate.deadline_at, candidate.trigger_rule,
      JSON.stringify(candidate.trigger_data || {}), candidate.icp_criterion,
      candidate.auto_create_corrective_action, candidate.generated_by_rule
    ]
  );
  return { ...inserted.rows[0], generated: true };
}

async function loadCaseContext(client, tenantId, caseId) {
  const caseResult = await client.query(
    `SELECT *
       FROM compliance_cases
      WHERE id = $1 AND tenant_id = $2`,
    [caseId, tenantId]
  );
  const record = caseResult.rows[0];
  if (!record) return null;
  const [screenings, classifications, determinations, conditions, documents, parties, overrides] = await Promise.all([
    client.query(
      `SELECT sr.*, p.legal_name AS party_name, sen.raw_name AS matched_entity
         FROM screening_results sr
         LEFT JOIN parties p ON p.id = sr.party_id AND p.tenant_id = sr.tenant_id
         LEFT JOIN sanctions_entries se ON se.id = sr.matched_entry_id
         LEFT JOIN LATERAL (
           SELECT raw_name
             FROM sanctions_entry_names
            WHERE entry_id = se.id
            ORDER BY CASE WHEN name_type = 'PRIMARY' THEN 0 ELSE 1 END, id
            LIMIT 1
         ) sen ON TRUE
        WHERE sr.case_id = $1 AND sr.tenant_id = $2
        ORDER BY sr.top_score DESC, sr.screened_at DESC`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT *
         FROM classification_results
        WHERE case_id = $1 AND tenant_id = $2
        ORDER BY created_at DESC`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT *
         FROM licence_determinations
        WHERE case_id = $1 AND tenant_id = $2
        ORDER BY id DESC
        LIMIT 1`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT lce.*, ld.outcome, ld.exception_code
         FROM licence_condition_evaluations lce
         JOIN licence_determinations ld ON ld.id = lce.determination_id
        WHERE ld.case_id = $1 AND lce.tenant_id = $2`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT *
         FROM case_documents
        WHERE case_id = $1 AND tenant_id = $2
        ORDER BY created_at DESC`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT cp.party_id, cp.party_role, p.legal_name, p.country_code
         FROM case_parties cp
         JOIN parties p ON p.id = cp.party_id AND p.tenant_id = cp.tenant_id
        WHERE cp.case_id = $1 AND cp.tenant_id = $2`,
      [caseId, tenantId]
    ),
    client.query(
      `SELECT *
         FROM override_records
        WHERE case_id = $1 AND tenant_id = $2
        ORDER BY created_at DESC`,
      [caseId, tenantId]
    )
  ]);
  const [evaluation] = await evaluateCases(client, tenantId, [record]);
  return {
    record,
    screenings: screenings.rows,
    classifications: classifications.rows,
    determination: determinations.rows[0] || null,
    conditions: conditions.rows,
    documents: documents.rows,
    parties: parties.rows,
    overrides: overrides.rows,
    evaluation: evaluation?.evaluation || {}
  };
}

async function caseCandidates(client, tenantId, context) {
  const { record, screenings, classifications, determination, conditions, documents, parties, overrides, evaluation } = context;
  const candidates = [];
  const score = riskScore(record);
  const thresholdResult = await client.query(
    `SELECT COALESCE(tt.value, td.platform_default) AS value
       FROM threshold_definitions td
       LEFT JOIN tenant_thresholds tt ON tt.code = td.code AND tt.tenant_id = $1
      WHERE td.code = 'CECO_REVIEW_THRESHOLD'`,
    [tenantId]
  );
  const cecoThreshold = number(thresholdResult.rows[0]?.value, 70);
  const confirmedHit = screenings.find((item) => String(item.status).toUpperCase() === 'CONFIRMED_HIT');
  const potentialHit = screenings.find((item) => ['POTENTIAL_HIT', 'POSSIBLE_HIT'].includes(String(item.status).toUpperCase()));
  const endUse = String(record.declared_end_use || record.stated_end_use || '').trim();
  const determinationOutcome = String(determination?.outcome || '').toUpperCase();

  if (record.state === 'BLOCKED' && confirmedHit) {
    candidates.push(action({
      rule: 'SANCTIONS_BLOCK_LEGAL_NOTIFY', urgency: 'IMMEDIATE', category: 'LEGAL',
      title: 'Notify legal counsel — sanctions match confirmed',
      description: 'A confirmed sanctions match has permanently blocked this case. Notify legal counsel immediately, do not ship any goods related to this transaction, preserve the full dossier, and assess whether voluntary self-disclosure to BIS is required.',
      responsibleRole: 'CECO', deadlineHours: 24, caseId: record.id,
      criterion: 8, autoCreate: true,
      triggerData: { matched_entity: confirmedHit.matched_entity, list_source: confirmedHit.source_code, match_score: confirmedHit.top_score }
    }));
  }
  if (record.state === 'SCREENING_REVIEW' && potentialHit && hoursSince(record.created_at) > 24) {
    candidates.push(action({
      rule: 'POTENTIAL_HIT_UNRESOLVED', urgency: 'IMMEDIATE', category: 'SCREENING',
      title: 'Resolve potential sanctions match — overdue',
      description: `The potential sanctions match on ${potentialHit.party_name || 'the screened party'} has been unresolved for ${Math.round(hoursSince(record.created_at))} hours. Confirm it as a false positive or a real match before this case proceeds.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 0, caseId: record.id,
      triggerData: { party_name: potentialHit.party_name, matched_entity: potentialHit.matched_entity, hours_pending: Math.round(hoursSince(record.created_at)) }
    }));
  }
  if (determinationOutcome === 'REQUIRED' && !documents.length) {
    candidates.push(action({
      rule: 'LICENCE_REQUIRED_NO_DOCUMENT', urgency: 'IMMEDIATE', category: 'LICENCE',
      title: 'Obtain export licence before shipment',
      description: `This transaction requires an export licence from ${determination?.required_authority || 'the responsible authority'}, but no licence document is attached. Do not ship until the licence is obtained and attached.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 24, caseId: record.id,
      criterion: 5, triggerData: { eccn: classifications[0]?.eccn || null, licence_authority: determination?.required_authority || null, regime: determination?.regulatory_basis || null }
    }));
  }
  if (score >= cecoThreshold && ((!record.ceco_review_required) || (record.state === 'APPROVED' && !record.ceco_reviewed_at))) {
    candidates.push(action({
      rule: 'HIGH_RISK_NO_CECO_REVIEW', urgency: 'IMMEDIATE', category: 'CECO_REVIEW',
      title: 'Retrospective CECO review required',
      description: `This case scored ${score}/100, meeting the CECO review threshold of ${cecoThreshold}. A retrospective CECO review and written justification must be documented for BAFA audit purposes.`,
      responsibleRole: 'CECO', deadlineHours: 24, caseId: record.id,
      criterion: 3, autoCreate: true, triggerData: { risk_score: score, threshold: cecoThreshold }
    }));
  }
  if (determinationOutcome === 'EXCEPTION' && conditions.some((item) => String(item.status).toUpperCase() === 'MET') && !documents.length) {
    candidates.push(action({
      rule: 'EXCEPTION_MET_NO_EVIDENCE', urgency: 'IMMEDIATE', category: 'DOCUMENTATION',
      title: 'Licence exception evidence required',
      description: `This case used licence exception ${determination.exception_code || 'the recorded exception'}, which requires documentary evidence of eligibility. Attach supporting evidence immediately.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 24, caseId: record.id,
      criterion: 6, triggerData: { exception_code: determination.exception_code || null }
    }));
  }
  if (score >= 60 && (!endUse || /general use|commercial use|resale/i.test(endUse) || endUse.length < 30)) {
    candidates.push(action({
      rule: 'VAGUE_END_USE_HIGH_RISK', urgency: 'IMMEDIATE', category: 'END_USE',
      title: 'End use declaration insufficient for high-risk case',
      description: `The declared end use "${endUse || 'not provided'}" is too vague for a case with risk score ${score}/100. Request a detailed written end-use statement from the buyer before shipment.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 24, caseId: record.id,
      criterion: 5, triggerData: { declared_end_use: endUse, risk_score: score }
    }));
  }
  if (TERMINAL_STATES.has(record.state) && !documents.length) {
    candidates.push(action({
      rule: 'NO_DOCUMENT_UPLOADED', urgency: 'IMMEDIATE', category: 'DOCUMENTATION',
      title: 'No supporting document on record',
      description: 'This case was decided without document evidence. Upload the commercial invoice, packing list, or order confirmation retroactively and re-run extraction to satisfy BAFA Criterion 6.',
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 24, caseId: record.id,
      criterion: 6, triggerData: { state: record.state }
    }));
  }

  const classification = classifications[0];
  const classificationConfidence = normalisedConfidence(classification?.confidence);
  if (record.state === 'APPROVED' && classificationConfidence != null && classificationConfidence < 0.70) {
    candidates.push(action({
      rule: 'LOW_CLASSIFICATION_CONFIDENCE', urgency: 'FOLLOW_UP', category: 'CLASSIFICATION',
      title: 'Commission manual ECCN review',
      description: `The product was classified as ${classification.eccn || 'EAR99'} with only ${Math.round(classificationConfidence * 100)}% confidence. Commission a technical export-control review and attach the result.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 30 * 24, caseId: record.id,
      criterion: 5, triggerData: { eccn: classification.eccn || null, confidence: classificationConfidence, product_description: record.product_description || null }
    }));
  }

  const partyIds = parties.map((party) => party.party_id);
  if (partyIds.length) {
    const repeatResult = await client.query(
      `SELECT sr.party_id, p.legal_name AS party_name, COUNT(DISTINCT sr.case_id)::int AS hit_count,
              array_agg(DISTINCT c.case_ref ORDER BY c.case_ref) AS case_refs
         FROM screening_results sr
         JOIN compliance_cases c ON c.id = sr.case_id AND c.tenant_id = sr.tenant_id
         JOIN parties p ON p.id = sr.party_id AND p.tenant_id = sr.tenant_id
        WHERE sr.tenant_id = $1
          AND sr.party_id = ANY($2::uuid[])
          AND sr.status IN ('POTENTIAL_HIT', 'POSSIBLE_HIT')
          AND sr.screened_at >= now() - interval '90 days'
        GROUP BY sr.party_id, p.legal_name
       HAVING COUNT(DISTINCT sr.case_id) >= 2`,
      [tenantId, partyIds]
    );
    for (const repeat of repeatResult.rows) {
      candidates.push(action({
        rule: 'PARTY_REPEAT_POTENTIAL_HIT', urgency: 'FOLLOW_UP', category: 'SCREENING',
        title: `Enhanced due diligence required for ${repeat.party_name}`,
        description: `The party ${repeat.party_name} has triggered potential sanctions matches on ${repeat.hit_count} cases in the last 90 days. Request a company profile, UBO declaration, and end-user certificate before processing further transactions.`,
        responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 14 * 24, caseId: record.id,
        criterion: 4, triggerData: { party_name: repeat.party_name, hit_count: repeat.hit_count, case_refs: repeat.case_refs }
      }));
    }
  }
  if (evaluation.decision_quality_grade === 'F') {
    candidates.push(action({
      rule: 'DECISION_QUALITY_F_GRADE', urgency: 'FOLLOW_UP', category: 'TRAINING',
      title: 'Decision quality below acceptable standard',
      description: `This case scored ${evaluation.decision_quality_score || 0}/100 for decision quality — grade F. Review the decision with the officer and document corrective steps. Failed checks: ${Object.entries(evaluation.decision_quality_breakdown || {}).filter(([, check]) => !check.pass).map(([key]) => key.replaceAll('_', ' ')).join(', ') || 'not recorded'}.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 14 * 24, caseId: record.id,
      criterion: 4, triggerData: { score: evaluation.decision_quality_score || 0, failed_checks: evaluation.decision_quality_breakdown || {} }
    }));
  }
  if (evaluation.agent_agreement_score != null && evaluation.agent_agreement_score < 50 && score >= 60) {
    candidates.push(action({
      rule: 'AGENT_CONFLICT_HIGH_RISK', urgency: 'FOLLOW_UP', category: 'CALIBRATION',
      title: 'Conflicting agent signals on high-risk case',
      description: `The compliance agents gave contradictory risk signals on this high-risk case (agreement score: ${evaluation.agent_agreement_score}/100). Manually review the conflicts before relying on the final risk score.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 7 * 24, caseId: record.id,
      criterion: 5, triggerData: { conflicts: evaluation.agent_conflicts || [], agreement_score: evaluation.agent_agreement_score }
    }));
  }
  const override = overrides[0];
  if (override && String(override.system_recommendation).toUpperCase() !== String(override.human_decision).toUpperCase() && String(override.rationale || '').trim().length < 50) {
    candidates.push(action({
      rule: 'OVERRIDE_WITHOUT_JUSTIFICATION', urgency: 'FOLLOW_UP', category: 'WORKFLOW',
      title: 'AI recommendation override requires justification',
      description: `The officer overrode the AI recommendation (${override.system_recommendation}) with minimal notes (${String(override.rationale || '').trim().length} characters). Amend the decision notes with a substantive BAFA-auditable explanation.`,
      responsibleRole: 'COMPLIANCE_OFFICER', deadlineHours: 7 * 24, caseId: record.id,
      criterion: 6, triggerData: { ai_recommendation: override.system_recommendation, officer_decision: override.human_decision, notes_length: String(override.rationale || '').trim().length }
    }));
  }
  const cycleHours = record.decided_at ? (new Date(record.decided_at) - new Date(record.created_at)) / 36e5 : null;
  if (record.state === 'APPROVED' && cycleHours != null && cycleHours < 0.5) {
    candidates.push(action({
      rule: 'SPEED_OUTLIER', urgency: 'FOLLOW_UP', category: 'WORKFLOW',
      title: 'Case decided unusually quickly — verify review',
      description: `This case was submitted and approved in ${Math.round(cycleHours * 60)} minutes. Verify that all agent results were reviewed before the decision was made.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 7 * 24, caseId: record.id,
      triggerData: { cycle_time_minutes: Math.round(cycleHours * 60) }
    }));
  }
  if (TERMINAL_STATES.has(record.state) && cycleHours != null && cycleHours > 120) {
    candidates.push(action({
      rule: 'SLA_BREACH', urgency: 'FOLLOW_UP', category: 'WORKFLOW',
      title: 'Case exceeded SLA — review workflow',
      description: `This case took ${Math.round(cycleHours)} hours to complete, significantly above the 72-hour SLA. Review the bottleneck and update workflow procedures to prevent recurrence.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 14 * 24, caseId: record.id,
      triggerData: { cycle_time_hours: Math.round(cycleHours * 10) / 10, bottleneck_step: 'See case audit events' }
    }));
  }
  return candidates;
}

async function generateRecommendedActions(caseId, tenantId, pgClient) {
  const context = await loadCaseContext(pgClient, tenantId, caseId);
  if (!context) return { generated_count: 0, actions: [] };
  const candidates = await caseCandidates(pgClient, tenantId, context);
  const actions = [];
  for (const candidate of candidates) actions.push(await upsertAction(pgClient, tenantId, candidate));
  return {
    generated_count: actions.filter((item) => item.generated).length,
    actions: actions.map(({ generated, ...item }) => item)
  };
}

async function generatePortfolioActionsForClient(client, tenantId) {
  const recordsResult = await client.query(
    `SELECT *
       FROM compliance_cases
      WHERE tenant_id = $1
        AND created_at >= now() - interval '90 days'
      ORDER BY created_at`,
    [tenantId]
  );
  const records = recordsResult.rows;
  const evaluated = records.length ? await evaluateCases(client, tenantId, records) : [];
  const candidates = [];
  const monthly = {};
  for (const record of evaluated) {
    const key = new Date(record.created_at).toISOString().slice(0, 7);
    monthly[key] ||= [];
    monthly[key].push(riskScore(record));
  }
  const months = Object.entries(monthly).sort(([a], [b]) => a.localeCompare(b)).slice(-3);
  const monthlyAverages = months.map(([month, values]) => ({ month, average: values.reduce((sum, value) => sum + value, 0) / values.length }));
  if (monthlyAverages.length === 3 && monthlyAverages[0].average < monthlyAverages[1].average && monthlyAverages[1].average < monthlyAverages[2].average) {
    candidates.push(action({
      rule: 'PORTFOLIO_RISK_TREND_INCREASING', urgency: 'PROGRAMME', category: 'PROGRAMME',
      title: 'Portfolio risk trend increasing — policy review',
      description: `Portfolio average risk has increased for three consecutive months (${monthlyAverages.map((item) => `${item.month}: ${item.average.toFixed(1)}`).join(', ')}). Convene a risk committee meeting and assess whether customer or product mix has shifted toward higher-risk transactions.`,
      responsibleRole: 'CECO', deadlineHours: 30 * 24, criterion: 2, autoCreate: true,
      triggerData: { monthly_averages: monthlyAverages }
    }));
  }
  const adherence = evaluated.map((item) => item.evaluation?.recommendation_adherence).filter((value) => value != null);
  const overrideRate = adherence.length ? adherence.filter((value) => value === false).length / adherence.length : 0;
  if (adherence.length && overrideRate > 0.2) {
    candidates.push(action({
      rule: 'HIGH_OVERRIDE_RATE', urgency: 'PROGRAMME', category: 'CALIBRATION',
      title: 'AI calibration review required',
      description: `Officers overrode AI recommendations on ${Math.round(overrideRate * 100)}% of cases in the last 90 days. Schedule a calibration session with SUPER_ADMIN to review thresholds and officer training.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 30 * 24, criterion: 4, autoCreate: true,
      triggerData: { override_rate: overrideRate, case_count: adherence.length }
    }));
  }
  const falsePositiveStats = await client.query(
    `SELECT COUNT(*) FILTER (WHERE decision = 'FALSE_POSITIVE_CONFIRMED')::int AS false_positives,
            COUNT(*)::int AS reviewed
       FROM screening_review_decisions
      WHERE tenant_id = $1 AND decided_at >= now() - interval '90 days'`,
    [tenantId]
  );
  const fp = falsePositiveStats.rows[0];
  const falsePositiveRate = number(fp?.reviewed) ? number(fp.false_positives, 0) / number(fp.reviewed) : 0;
  if (number(fp?.reviewed) && falsePositiveRate > 0.15) {
    candidates.push(action({
      rule: 'HIGH_FALSE_POSITIVE_RATE', urgency: 'PROGRAMME', category: 'SCREENING',
      title: 'Screening threshold review required',
      description: `The screening system produced false positives on ${Math.round(falsePositiveRate * 100)}% of reviewed potential hits in the last 90 days. Review the screening threshold with SUPER_ADMIN.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 30 * 24, criterion: 9,
      triggerData: { false_positive_rate: falsePositiveRate, false_positives: fp.false_positives, reviewed: fp.reviewed }
    }));
  }
  const officerGroups = {};
  evaluated.filter((item) => item.evaluation?.decision_quality_grade === 'F' && item.decided_by).forEach((item) => {
    officerGroups[item.decided_by] ||= { count: 0, case_refs: [] };
    officerGroups[item.decided_by].count += 1;
    officerGroups[item.decided_by].case_refs.push(item.case_ref);
  });
  for (const [officerId, group] of Object.entries(officerGroups)) {
    if (group.count < 3) continue;
    const officer = await client.query(`SELECT COALESCE(display_name, email) AS name FROM users WHERE id = $1 AND tenant_id = $2`, [officerId, tenantId]);
    candidates.push(action({
      rule: 'REPEATED_F_GRADE_OFFICER', urgency: 'PROGRAMME', category: 'TRAINING',
      title: 'Officer training required',
      description: `Officer ${officer.rows[0]?.name || officerId} has received F-grade decision quality scores on ${group.count} cases in the last 90 days. Mandatory compliance training is required.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 30 * 24, criterion: 7, autoCreate: true,
      triggerData: { officer_id: officerId, officer_name: officer.rows[0]?.name || officerId, case_count: group.count, case_refs: group.case_refs }
    }));
  }
  const destinationGroups = {};
  evaluated.forEach((record) => {
    const score = riskScore(record);
    if (score < 60) return;
    const country = record.destination_country || 'UNKNOWN';
    destinationGroups[country] ||= { scores: [], case_refs: [] };
    destinationGroups[country].scores.push(score);
    destinationGroups[country].case_refs.push(record.case_ref);
  });
  for (const [country, group] of Object.entries(destinationGroups)) {
    if (group.scores.length < 3) continue;
    const average = group.scores.reduce((sum, value) => sum + value, 0) / group.scores.length;
    candidates.push(action({
      rule: 'DESTINATION_COUNTRY_PATTERN', urgency: 'FOLLOW_UP', category: 'PROGRAMME',
      title: 'Country risk policy review recommended',
      description: `${group.scores.length} cases to ${country} in the last 90 days have been rated HIGH risk or above. Consider enhanced due diligence and mandatory end-user evidence for this destination.`,
      responsibleRole: 'COMPLIANCE_ADMIN', deadlineHours: 30 * 24, criterion: 2,
      triggerData: { country, case_count: group.scores.length, avg_risk: average, case_refs: group.case_refs }
    }));
  }
  const actions = [];
  for (const candidate of candidates) actions.push(await upsertAction(client, tenantId, candidate));
  return { generated_count: actions.filter((item) => item.generated).length, actions: actions.map(({ generated, ...item }) => item) };
}

async function evaluatePortfolioActions(tenantId, poolOrClient) {
  if (typeof poolOrClient.release === 'function') {
    return generatePortfolioActionsForClient(poolOrClient, tenantId);
  }
  const client = await poolOrClient.connect();
  try {
    await beginTenantTransaction(client, tenantId);
    const result = await generatePortfolioActionsForClient(client, tenantId);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  generateRecommendedActions,
  evaluatePortfolioActions,
  ROLE_PRIORITY
};