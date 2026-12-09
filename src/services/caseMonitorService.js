'use strict';

const { getCaseEvaluation } = require('./caseEvaluationService');

const AGENTS = Object.freeze([
  { code: 'DOCUMENT', name: 'Document Intelligence', order: 0 },
  { code: 'SANCTIONS', name: 'Sanctions Screening', order: 1 },
  { code: 'CLASSIFIER_EXTRACTION', name: 'Classification Attribute Extraction', order: 2 },
  { code: 'CLASSIFIER_REASONING', name: 'Classification Candidate Reasoning', order: 3 },
  { code: 'END_USER', name: 'End User Assessment', order: 4 },
  { code: 'END_USE', name: 'End Use Assessment', order: 5 },
  { code: 'RISK', name: 'Risk Assessment', order: 6 },
  { code: 'LICENCE', name: 'Licence Determination', order: 7 },
  { code: 'RECOMMENDATION', name: 'Unified Recommendation', order: 8 }
]);

const TERMINAL_STATES = new Set(['APPROVED', 'BLOCKED', 'REJECTED', 'AWAITING_CECO_REVIEW', 'PENDING_DECISION']);

function json(value, fallback = {}) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function iso(value) {
  return value ? new Date(value).toISOString() : null;
}

function duration(startedAt, completedAt) {
  if (!startedAt) return null;
  const end = completedAt ? new Date(completedAt).getTime() : Date.now();
  return Math.max(0, end - new Date(startedAt).getTime());
}

function compact(value, max = 240) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function auditAgent(event) {
  const after = json(event.after_state);
  const type = event.event_type || '';
  if (type.includes('SCREENING')) return 'SANCTIONS';
  if (type.startsWith('CLASSIFICATION_') || type.includes('CLASSIFICATION')) {
    return after.stage === 'EXTRACTION' ? 'CLASSIFIER_EXTRACTION' : after.stage === 'REASONING' ? 'CLASSIFIER_REASONING' : 'CLASSIFIER_REASONING';
  }
  if (type.includes('END_USER')) return 'END_USER';
  if (type.includes('END_USE')) return 'END_USE';
  if (type.includes('RISK')) return 'RISK';
  if (type.includes('LICENCE')) return 'LICENCE';
  if (type.includes('RECOMMENDATION') || type === 'ORCHESTRATION_COMPLETED') return 'RECOMMENDATION';
  if (type.includes('DOCUMENT')) return 'DOCUMENT';
  return null;
}

function eventDetail(event) {
  const after = json(event.after_state);
  const before = json(event.before_state);
  return {
    id: event.id,
    event_type: event.event_type,
    timestamp: iso(event.occurred_at),
    actor: event.actor_name || event.actor_type,
    agent: auditAgent(event),
    from_state: before.state || null,
    to_state: after.state || null,
    detail: compact(event.rationale || Object.entries(after).map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · '))
  };
}

function finding(value) {
  return compact(value, 180);
}

function resultFor(agent, data) {
  if (agent.code === 'DOCUMENT') {
    const document = data.documents[0];
    const fields = json(document?.extracted_fields, {});
    const keyFindings = Object.entries(fields).slice(0, 8).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${finding(value)}`);
    return {
      result_type: document?.extraction_status === 'FAILED' ? 'FAILED' : document ? 'SUCCESS' : null,
      confidence_score: document?.extraction_confidence_avg == null ? null : Number(document.extraction_confidence_avg) / 100,
      summary: document ? `${document.original_filename} processed${document.detected_language ? ` (${document.detected_language})` : ''}.` : null,
      key_findings: keyFindings,
      full_output: fields,
      input_data: document ? { document_type: document.document_type, filename: document.original_filename } : {},
      input_summary: document ? { document_type: document.document_type, filename: document.original_filename } : {}
    };
  }
  if (agent.code === 'SANCTIONS') {
    const hits = data.screenings.filter((item) => ['POSSIBLE_HIT', 'POTENTIAL_HIT', 'CONFIRMED_HIT'].includes(item.status));
    return {
      result_type: data.screenings.length ? hits.some((item) => item.status === 'CONFIRMED_HIT') ? 'PARTIAL' : 'SUCCESS' : null,
      confidence_score: data.screenings.length ? Math.max(...data.screenings.map((item) => Number(item.top_score || 0))) / 100 : null,
      summary: data.screenings.length ? `${data.screenings.length} list checks completed; ${hits.length} potential or confirmed hits.` : null,
      key_findings: [`Lists checked: ${new Set(data.screenings.map((item) => item.source_code)).size}`, `Total checks: ${data.screenings.length}`, `Potential hits: ${hits.length}`],
      full_output: data.screenings,
      input_data: { party_count: new Set(data.screenings.map((item) => item.party_id)).size, list_count: new Set(data.screenings.map((item) => item.source_code)).size },
      input_summary: { parties_count: new Set(data.screenings.map((item) => item.party_id)).size, list_count: new Set(data.screenings.map((item) => item.source_code)).size }
    };
  }
  if (agent.code === 'CLASSIFIER_EXTRACTION' || agent.code === 'CLASSIFIER_REASONING') {
    const run = data.classificationRuns.find((item) => item.stage === (agent.code === 'CLASSIFIER_EXTRACTION' ? 'EXTRACTION' : 'REASONING'));
    const result = data.classifications[0];
    return {
      result_type: run?.status === 'FAILED' ? 'FAILED' : run ? 'SUCCESS' : null,
      confidence_score: result?.confidence == null ? null : Number(result.confidence) / 100,
      summary: run ? `${agent.name} ${run.status.toLowerCase()}.` : null,
      key_findings: result ? [`ECCN: ${result.eccn || (result.is_ear99 ? 'EAR99' : 'Pending')}`, `Confidence: ${result.confidence}%`, `Candidates considered: ${(result.candidates_considered || []).length}`] : [],
      full_output: run?.output || result || {},
      input_data: { product_count: data.productCount },
      input_summary: { line_items_count: data.productCount }
    };
  }
  if (agent.code === 'END_USER' || agent.code === 'END_USE' || agent.code === 'RISK') {
    const assessment = data.assessments.find((item) => item.assessment_type === agent.code);
    return {
      result_type: assessment ? 'SUCCESS' : null,
      confidence_score: assessment?.score == null ? null : Number(assessment.score) / 100,
      summary: assessment ? `${agent.name} completed with a score of ${assessment.score}.` : null,
      key_findings: assessment ? [`Score: ${assessment.score}`, `Review required: ${assessment.requires_review ? 'Yes' : 'No'}`, finding(assessment.reasoning)] : [],
      full_output: assessment || {},
      input_data: { case_context: 'Summarized case context; raw party and document PII omitted.' },
      input_summary: { case_context: 'Summarized case context; raw party and document PII omitted.' }
    };
  }
  if (agent.code === 'LICENCE') {
    const determination = data.determination;
    return {
      result_type: determination ? 'SUCCESS' : null,
      confidence_score: determination ? 1 : null,
      summary: determination ? `Licence outcome: ${determination.outcome}.` : null,
      key_findings: determination ? [`Outcome: ${determination.outcome}`, `Authority: ${determination.required_authority || 'Not specified'}`, `Exception: ${determination.exception_code || 'None'}`] : [],
      full_output: determination || {},
      input_data: { case_context: 'Summarized case context; raw party and document PII omitted.' },
      input_summary: { case_context: 'Summarized case context; raw party and document PII omitted.' }
    };
  }
  const recommendation = data.case.unified_recommendation;
  return {
    result_type: recommendation ? 'SUCCESS' : null,
    confidence_score: recommendation?.weighted_confidence ?? null,
    summary: recommendation ? `Recommendation: ${recommendation.recommendation}.` : null,
    key_findings: recommendation ? [`Recommendation: ${recommendation.recommendation}`, `Risk score: ${recommendation.risk_score}`, `Primary risk factor: ${recommendation.primary_risk_factor || 'Not available'}`] : [],
    full_output: recommendation || {},
    input_data: { case_state: data.case.state },
    input_summary: { case_state: data.case.state }
  };
}

function statusFor(agent, data, events, result) {
  const relevant = events.filter((event) => auditAgent(event) === agent.code);
  const failed = relevant.some((event) => event.event_type.includes('FAILED'));
  if (failed || result.result_type === 'FAILED') return 'FAILED';
  if (result.result_type) return 'COMPLETED';
  if (agent.code === 'RECOMMENDATION' && ['BLOCKED', 'APPROVED', 'REJECTED', 'AWAITING_CECO_REVIEW', 'PENDING_DECISION'].includes(data.case.state)) return 'COMPLETED';
  if (agent.code === 'CLASSIFIER_EXTRACTION' || agent.code === 'CLASSIFIER_REASONING') {
    const run = data.classificationRuns.find((item) => item.stage === (agent.code === 'CLASSIFIER_EXTRACTION' ? 'EXTRACTION' : 'REASONING'));
    if (run?.status === 'FAILED') return 'FAILED';
    if (run?.status === 'COMPLETED') return 'COMPLETED';
    if (data.jobs.some((job) => ['QUEUED', 'PROCESSING'].includes(job.status))) return 'RUNNING';
  }
  if (data.case.state === 'FAILED' && relevant.length) return 'FAILED';
  if (relevant.length || (agent.code === 'SANCTIONS' && data.case.state === 'SCREENING')) return 'RUNNING';
  return 'WAITING';
}

async function loadCaseMonitorData(client, { caseId, tenantId }) {
  const caseResult = await client.query(
    `SELECT c.*, t.name AS tenant_name,
            COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS submitted_by_name
       FROM compliance_cases c
       JOIN tenants t ON t.id = c.tenant_id
       LEFT JOIN users u ON u.id = c.decided_by
      WHERE c.id = $1 AND c.tenant_id = $2`,
    [caseId, tenantId]
  );
  const documents = await client.query(`SELECT id, document_type, original_filename, detected_language, extraction_status, extracted_fields, extraction_confidence_avg, extraction_agent_version_id, created_at FROM case_documents WHERE case_id = $1 AND tenant_id = $2 ORDER BY created_at DESC`, [caseId, tenantId]);
  const screenings = await client.query(`SELECT sr.*, ls.name AS list_name, sen.raw_name AS matched_entity_name FROM screening_results sr JOIN list_sources ls ON ls.code = sr.source_code LEFT JOIN sanctions_entries se ON se.id = sr.matched_entry_id LEFT JOIN sanctions_entry_names sen ON sen.entry_id = se.id AND sen.name_type = 'PRIMARY' WHERE sr.case_id = $1 AND sr.tenant_id = $2 ORDER BY sr.screened_at, sr.source_code`, [caseId, tenantId]);
  const classifications = await client.query(`SELECT cr.*, av.version_label, av.model_id FROM classification_results cr JOIN agent_versions av ON av.id = cr.agent_version_id WHERE cr.case_id = $1 AND cr.tenant_id = $2 ORDER BY cr.created_at DESC`, [caseId, tenantId]);
  const classificationRuns = await client.query(`SELECT car.*, av.version_label, av.model_id FROM classification_agent_runs car JOIN agent_versions av ON av.id = car.agent_version_id WHERE car.tenant_id = $1 AND car.classification_result_id IN (SELECT id FROM classification_results WHERE case_id = $2 AND tenant_id = $1) ORDER BY car.created_at`, [tenantId, caseId]);
  const jobs = await client.query(`SELECT status, attempts, error_code, error_detail, created_at, claimed_at, completed_at FROM classification_jobs WHERE case_id = $1 AND tenant_id = $2 ORDER BY created_at`, [caseId, tenantId]);
  const assessments = await client.query(`SELECT ar.*, av.version_label, av.model_id FROM assessment_results ar JOIN agent_versions av ON av.id = ar.agent_version_id WHERE ar.case_id = $1 AND ar.tenant_id = $2 ORDER BY ar.assessment_type`, [caseId, tenantId]);
  const determination = await client.query(`SELECT ld.*, av.version_label, av.model_id, COALESCE(jsonb_agg(jsonb_build_object('status', lce.status, 'evidence', lce.evidence, 'condition_id', lce.condition_id)) FILTER (WHERE lce.id IS NOT NULL), '[]'::jsonb) AS condition_evaluations FROM licence_determinations ld JOIN agent_versions av ON av.id = ld.agent_version_id LEFT JOIN licence_condition_evaluations lce ON lce.determination_id = ld.id WHERE ld.case_id = $1 AND ld.tenant_id = $2 GROUP BY ld.id, av.id ORDER BY ld.id DESC LIMIT 1`, [caseId, tenantId]);
  const audits = await client.query(`SELECT ae.*, COALESCE(NULLIF(to_jsonb(u)->>'display_name', ''), u.email) AS actor_name FROM audit_events ae LEFT JOIN users u ON u.id = ae.actor_id WHERE ae.case_id = $1 AND ae.tenant_id = $2 ORDER BY ae.occurred_at, ae.sequence_no`, [caseId, tenantId]);
  const products = await client.query(`SELECT count(*)::int AS count FROM case_products WHERE case_id = $1 AND tenant_id = $2`, [caseId, tenantId]);
  const recommendedActions = await client.query(`SELECT urgency, status, count(*)::int AS count FROM case_recommended_actions WHERE case_id = $1 AND tenant_id = $2 GROUP BY urgency, status`, [caseId, tenantId]);
  const caseRecord = caseResult.rows[0];
  if (!caseRecord) return null;
  const data = {
    case: { ...caseRecord, unified_recommendation: json(caseRecord.unified_recommendation, null) },
    documents: documents.rows,
    screenings: screenings.rows,
    classifications: classifications.rows,
    classificationRuns: classificationRuns.rows,
    jobs: jobs.rows,
    assessments: assessments.rows,
    determination: determination.rows[0] || null,
    audits: audits.rows,
    productCount: products.rows[0]?.count || 0
  };
  const evaluation = await getCaseEvaluation(client, tenantId, caseRecord);
  const actionSummary = recommendedActions.rows.reduce((result, row) => {
    result[row.urgency] ||= { open: 0, total: 0 };
    result[row.urgency].total += row.count;
    if (!['RESOLVED', 'DISMISSED', 'AUTO_CREATED_ICP'].includes(row.status)) result[row.urgency].open += row.count;
    return result;
  }, {});
  const sequenceLog = audits.rows.map(eventDetail);
  const agents = AGENTS.map((definition) => {
    const result = resultFor(definition, data);
    const relevant = audits.rows.filter((event) => auditAgent(event) === definition.code);
    const startedAt = relevant[0]?.occurred_at || (definition.code === 'DOCUMENT' ? data.documents[0]?.created_at : null);
    const completedAt = relevant.at(-1)?.occurred_at || (result.result_type ? data.classifications[0]?.created_at : null);
    const run = data.classificationRuns.find((item) => item.stage === (definition.code === 'CLASSIFIER_EXTRACTION' ? 'EXTRACTION' : 'REASONING'));
    const version = run || data.classifications[0] || data.assessments.find((item) => item.assessment_type === definition.code) || data.determination;
    return {
      agent_name: definition.name,
      agent_type: definition.code,
      execution_order: definition.order,
      status: statusFor(definition, data, audits.rows, result),
      started_at: iso(startedAt),
      completed_at: iso(completedAt),
      duration_ms: duration(startedAt, completedAt),
      agent_version: version?.version_label || null,
      model_used: version?.model_id || (definition.code === 'SANCTIONS' ? 'deterministic' : null),
      result,
      audit_events: relevant.map(eventDetail),
      audit_event_count: relevant.length,
      error: data.jobs.find((job) => job.error_code) ? { error_code: data.jobs.find((job) => job.error_code).error_code, error_message: data.jobs.find((job) => job.error_code).error_detail, retry_count: data.jobs.find((job) => job.error_code).attempts } : null
    };
  });
  const stateEvents = audits.rows.filter((event) => json(event.before_state).state || json(event.after_state).state);
  const submittedAt = caseRecord.created_at;
  const lastEvent = audits.rows.at(-1)?.occurred_at || submittedAt;
  const stateTimeline = stateEvents.map((event, index) => {
    const before = json(event.before_state);
    const after = json(event.after_state);
    const next = stateEvents[index + 1]?.occurred_at;
    return {
      from_state: before.state || null,
      to_state: after.state || null,
      changed_at: iso(event.occurred_at),
      duration_in_previous_state_ms: next
        ? duration(event.occurred_at, next)
        : duration(event.occurred_at, caseRecord.decided_at || lastEvent)
    };
  });
  const recommendation = data.case.unified_recommendation || {};
  const riskScore = recommendation.risk_score != null
    ? Number(recommendation.risk_score)
    : String(caseRecord.overall_risk).toUpperCase() === 'BLOCKED' ? 100 : null;
  const openActionCount = Object.values(actionSummary).reduce((sum, item) => sum + item.open, 0);
  return {
    tenant_id: tenantId,
    case_ref: caseRecord.case_ref,
    tenant_name: caseRecord.tenant_name,
    case_state: caseRecord.state,
    submitted_at: iso(submittedAt),
    decided_at: iso(caseRecord.decided_at),
    submitted_by: caseRecord.submitted_by_name,
    elapsed_ms: duration(submittedAt, caseRecord.decided_at || lastEvent),
    overall_risk_score: riskScore,
    weighted_confidence: data.case.weighted_confidence == null ? data.case.unified_recommendation?.weighted_confidence || null : Number(data.case.weighted_confidence),
    recommendation: recommendation.recommendation || null,
    primary_risk_factor: recommendation.primary_risk_factor || null,
    decision_quality_score: evaluation?.decision_quality_score ?? recommendation.decision_quality_score ?? null,
    decision_quality_grade: evaluation?.decision_quality_grade ?? recommendation.decision_quality_grade ?? null,
    recommendation_adherence: evaluation?.recommendation_adherence ?? recommendation.recommendation_adherence ?? null,
    conflicts: evaluation?.agent_conflicts || recommendation.agent_conflicts || recommendation.conflicts || [],
    agents,
    sequence_log: sequenceLog,
    state_timeline: stateTimeline,
    timeline: {
      submitted_at: iso(submittedAt),
      screening_started_at: iso(audits.rows.find((event) => event.event_type === 'CASE_SUBMITTED_FOR_SCREENING')?.occurred_at),
      screening_completed_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_SCREENING_COMPLETED')?.occurred_at),
      classification_started_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_CLASSIFICATION_QUEUED')?.occurred_at),
      classification_completed_at: iso(audits.rows.find((event) => event.event_type === 'CLASSIFICATION_COMPLETED')?.occurred_at),
      assessments_started_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_END_USER_END_USE_COMPLETED')?.occurred_at),
      assessments_completed_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_RISK_COMPLETED')?.occurred_at),
      risk_completed_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_RISK_COMPLETED')?.occurred_at),
      licence_completed_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_LICENCE_COMPLETED')?.occurred_at),
      recommendation_at: iso(audits.rows.find((event) => event.event_type === 'ORCHESTRATION_COMPLETED')?.occurred_at),
      total_duration_ms: duration(submittedAt, caseRecord.decided_at || lastEvent)
    },
    audit_trail: audits.rows.map(eventDetail),
    recommended_actions: {
      immediate_count: actionSummary.IMMEDIATE?.open || 0,
      follow_up_count: actionSummary.FOLLOW_UP?.open || 0,
      programme_count: actionSummary.PROGRAMME?.open || 0,
      total_count: openActionCount
    },
    raw: {
      case: caseRecord,
      screenings: data.screenings,
      classifications: data.classifications,
      classification_runs: data.classificationRuns,
      assessments: data.assessments,
      determination: data.determination
    },
    terminal: TERMINAL_STATES.has(caseRecord.state)
  };
}

module.exports = { AGENTS, TERMINAL_STATES, loadCaseMonitorData };