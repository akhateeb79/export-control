'use strict';

function asJson(value, fallback = null) {
  if (value && typeof value === 'object') return value;
  if (value == null) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function numberOrNull(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function riskScore(record) {
  const recommendation = asJson(record.unified_recommendation, {});
  const direct = numberOrNull(record.risk_score ?? record.overall_risk_score ?? recommendation.risk_score);
  if (direct != null) return Math.max(0, Math.min(100, direct));
  return {
    MINIMAL: 10, LOW: 25, MEDIUM: 50, MODERATE: 50,
    HIGH: 75, VERY_HIGH: 88, CRITICAL: 100, BLOCKED: 100
  }[String(record.overall_risk || '').toUpperCase()] ?? null;
}

function riskBand(value) {
  const score = numberOrNull(value);
  if (score == null) return null;
  if (score <= 20) return 'MINIMAL';
  if (score <= 40) return 'LOW';
  if (score <= 60) return 'MODERATE';
  if (score <= 75) return 'HIGH';
  if (score <= 90) return 'VERY_HIGH';
  return 'CRITICAL';
}

function grade(score) {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function signalForScore(score) {
  const value = numberOrNull(score);
  if (value == null) return { risk_signal: 'UNKNOWN', confidence: null };
  return {
    risk_signal: value >= 76 ? 'CRITICAL' : value >= 61 ? 'HIGH' : value >= 41 ? 'MEDIUM' : 'LOW',
    confidence: Math.max(0, Math.min(1, value / 100))
  };
}

function classifierSignal(classifications) {
  const result = classifications[0];
  if (!result) return { risk_signal: 'UNKNOWN', confidence: null, detail: null };
  const eccn = String(result.eccn || (result.is_ear99 ? 'EAR99' : '')).toUpperCase();
  const prefix = Number.parseInt(eccn[0], 10);
  const signal = eccn === 'EAR99' ? 'LOW' : prefix === 3 ? 'MEDIUM' : [5, 6].includes(prefix) ? 'HIGH' : prefix >= 7 ? 'CRITICAL' : 'MEDIUM';
  return { risk_signal: signal, confidence: numberOrNull(result.confidence) != null ? numberOrNull(result.confidence) / 100 : null, detail: eccn || null };
}

function outcomeMatchesRecommendation(recommendation, state) {
  if (!recommendation || !state) return null;
  const target = String(recommendation).toUpperCase();
  const current = String(state).toUpperCase();
  if (['APPROVE', 'APPROVED', 'NLR', 'NOT_REQUIRED'].some((value) => target.includes(value))) return current === 'APPROVED';
  if (['BLOCK', 'BLOCKED', 'PROHIBITED', 'REJECT', 'REJECTED'].some((value) => target.includes(value))) return ['BLOCKED', 'REJECTED'].includes(current);
  return target.includes(current);
}

function cycleHours(record) {
  if (!record.created_at || !record.decided_at) return null;
  return (new Date(record.decided_at) - new Date(record.created_at)) / 36e5;
}

function booleanFlag(value) {
  return value === true || value === 'true';
}

function evaluate(record, evidence, portfolio) {
  const score = riskScore(record);
  const screeningStatuses = evidence.screenings.map((item) => String(item.status || '').toUpperCase());
  const distinctLists = new Set(evidence.screenings.map((item) => item.source_code).filter(Boolean)).size;
  const partyCount = Math.max(1, Number(record.party_count || evidence.partyCount || 1));
  const requiredLists = 4;
  const screeningComplete = evidence.screenings.length >= partyCount * requiredLists && distinctLists >= requiredLists;
  const classification = evidence.classifications[0];
  const confidence = classification ? numberOrNull(classification.confidence) : null;
  const docsUploaded = evidence.documents.length > 0;
  const extractionSucceeded = evidence.documents.some((document) => ['COMPLETED', 'EXTRACTED', 'SUCCESS'].includes(String(document.extraction_status || '').toUpperCase()));
  const endUseConfirmed = Boolean(String(record.stated_end_use || '').trim()) && evidence.assessments.some((item) => item.assessment_type === 'END_USE' && item.requires_review === false);
  const cecoComplete = !booleanFlag(record.ceco_review_required) || Boolean(record.ceco_reviewed_at);
  const notesLength = String(record.decision_rationale || '').trim().length;
  const hours = cycleHours(record);

  const checks = {
    document_evidence: {
      score: !docsUploaded ? 0 : extractionSucceeded ? 10 : 5,
      max: 10,
      pass: extractionSucceeded,
      detail: !docsUploaded ? 'No document uploaded' : extractionSucceeded ? 'Document uploaded and extraction succeeded' : 'Document uploaded but extraction did not succeed'
    },
    screening_completeness: {
      score: !evidence.screenings.length ? 0 : screeningComplete ? 20 : 10,
      max: 20,
      pass: screeningComplete,
      detail: !evidence.screenings.length ? 'Screening not completed' : `${distinctLists}/${requiredLists} lists and ${evidence.screenings.length} screening results`
    },
    classification_confidence: {
      score: confidence == null || confidence < 60 ? 0 : confidence >= 90 ? 15 : confidence >= 75 ? 10 : 5,
      max: 15,
      pass: confidence != null && confidence >= 90,
      detail: confidence == null ? 'Not classified' : `Classification confidence ${confidence}%`
    },
    end_use_confirmation: {
      score: endUseConfirmed ? 15 : 0,
      max: 15,
      pass: endUseConfirmed,
      detail: endUseConfirmed ? 'End use assessment confirmed' : 'End use confirmation is missing'
    },
    ceco_review_compliance: {
      score: cecoComplete ? 20 : 0,
      max: 20,
      pass: cecoComplete,
      detail: record.ceco_review_required ? (cecoComplete ? 'Required CECO review completed' : 'Required CECO review is incomplete') : 'CECO review was not required'
    },
    decision_notes_quality: {
      score: notesLength >= 50 ? 10 : notesLength >= 10 ? 5 : 0,
      max: 10,
      pass: notesLength >= 50,
      detail: `Decision notes: ${notesLength} characters`
    },
    sla_compliance: {
      score: hours != null && hours <= 72 ? 10 : hours != null && hours <= 120 ? 5 : 0,
      max: 10,
      pass: hours != null && hours <= 72,
      detail: hours == null ? 'Pending decision' : `Decision cycle: ${hours.toFixed(1)} hours`
    }
  };
  const qualityScore = Object.values(checks).reduce((sum, check) => sum + check.score, 0);

  const assessments = Object.fromEntries(evidence.assessments.map((item) => [item.assessment_type, item]));
  const classifier = classifierSignal(evidence.classifications);
  const sanctions = screeningStatuses.includes('CONFIRMED_HIT') ? 'CRITICAL' : screeningStatuses.some((item) => ['POTENTIAL_HIT', 'POSSIBLE_HIT'].includes(item)) ? 'MEDIUM' : screeningStatuses.length ? 'LOW' : 'UNKNOWN';
  const agents = [
    { agent: 'DOCUMENT', risk_signal: extractionSucceeded ? 'LOW' : docsUploaded ? 'MEDIUM' : 'UNKNOWN', confidence: extractionSucceeded ? 1 : docsUploaded ? 0.5 : null },
    { agent: 'SANCTIONS', risk_signal: sanctions, confidence: screeningStatuses.length ? 1 : null },
    { agent: 'CLASSIFIER', risk_signal: classifier.risk_signal, confidence: classifier.confidence, detail: classifier.detail },
    ...['END_USER', 'END_USE', 'RISK'].map((type) => ({ agent: type, ...signalForScore(assessments[type]?.score) })),
    { agent: 'LICENCE', risk_signal: ['PROHIBITED', 'REQUIRED'].includes(String(evidence.determination?.outcome || '').toUpperCase()) ? 'HIGH' : evidence.determination ? 'LOW' : 'UNKNOWN', confidence: evidence.determination ? 1 : null }
  ];
  const rank = { UNKNOWN: 0, LOW: 1, MEDIUM: 2, MODERATE: 2, HIGH: 3, CRITICAL: 4 };
  const knownSignals = agents.filter((agent) => agent.risk_signal !== 'UNKNOWN');
  const signalValues = knownSignals.map((agent) => rank[agent.risk_signal] ?? 0);
  const spread = signalValues.length ? Math.max(...signalValues) - Math.min(...signalValues) : null;
  const agreementScore = spread == null ? null : Math.max(0, Math.round(100 - spread * 25));
  const conflicts = [];
  for (let index = 0; index < knownSignals.length; index += 1) {
    for (let next = index + 1; next < knownSignals.length; next += 1) {
      if (Math.abs(rank[knownSignals[index].risk_signal] - rank[knownSignals[next].risk_signal]) >= 2) {
        conflicts.push({ agent1: knownSignals[index].agent, agent2: knownSignals[next].agent, signal1: knownSignals[index].risk_signal, signal2: knownSignals[next].risk_signal });
      }
    }
  }
  const agreement = agreementScore == null ? 'MIXED' : agreementScore >= 90 ? 'AGREE' : agreementScore >= 70 ? 'MIXED' : 'CONFLICT';
  const recommendation = asJson(record.unified_recommendation, {});
  const override = evidence.overrides[0];
  const recommendationText = override?.system_recommendation || recommendation.recommendation || recommendation.decision;
  const adherence = override ? String(override.system_recommendation).toUpperCase() === String(override.human_decision).toUpperCase() : outcomeMatchesRecommendation(recommendationText, record.state);
  const mean = numberOrNull(portfolio.mean);
  const stddev = numberOrNull(portfolio.stddev);
  const outlierFlags = {
    risk_outlier: score != null && mean != null && stddev != null && score > mean + 2 * stddev,
    speed_outlier: hours != null && hours < 0.5,
    override_without_notes: override ? String(override.system_recommendation).toUpperCase() !== String(override.human_decision).toUpperCase() && String(override.rationale || '').trim().length < 20 : false,
    incomplete_screening: Boolean(evidence.screenings.length) && !screeningComplete,
    low_confidence_approved: String(record.state).toUpperCase() === 'APPROVED' && (confidence == null || confidence < 70),
    agent_disagreement: agreement === 'CONFLICT'
  };
  const outlierList = Object.entries(outlierFlags).filter(([, value]) => value).map(([key]) => key);
  const percentile = score == null || !portfolio.scores.length ? null : Math.round((portfolio.scores.filter((value) => value <= score).length / portfolio.scores.length) * 100);
  const riskContext = { score, band: riskBand(score), percentile, portfolio_mean: mean, risk_vs_avg: score != null && mean != null ? Math.round((score - mean) * 10) / 10 : null };

  return {
    risk_score: score,
    risk_band: riskContext.band,
    risk_percentile: percentile,
    risk_vs_avg: riskContext.risk_vs_avg,
    risk_context: riskContext,
    decision_quality_score: qualityScore,
    decision_quality_grade: grade(qualityScore),
    decision_quality_breakdown: checks,
    compliance_completeness: qualityScore,
    agent_agreement_score: agreementScore,
    agent_agreement: agreement,
    agent_signals: agents,
    agent_conflicts: conflicts,
    recommendation_adherence: adherence,
    outlier_flags: outlierFlags,
    outlier_list: outlierList,
    overall_score: qualityScore,
    score: qualityScore,
    quality: { ...checks, total: qualityScore, grade: grade(qualityScore) },
    agreement: { score: agreementScore, label: agreement, agents, conflicts },
    agents,
    conflicts
  };
}

async function safeQuery(client, text, params = []) {
  try { return (await client.query(text, params)).rows; } catch { return []; }
}

async function evaluateCases(client, tenantId, records) {
  if (!records.length) return [];
  const ids = records.map((record) => record.id);
  const assessments = await safeQuery(client, `SELECT case_id, assessment_type, score, requires_review FROM assessment_results WHERE tenant_id = $1 AND case_id = ANY($2::uuid[])`, [tenantId, ids]);
  const screenings = await safeQuery(client, `SELECT case_id, source_code, status FROM screening_results WHERE tenant_id = $1 AND case_id = ANY($2::uuid[])`, [tenantId, ids]);
  const classifications = await safeQuery(client, `SELECT case_id, eccn, is_ear99, confidence FROM classification_results WHERE tenant_id = $1 AND case_id = ANY($2::uuid[]) ORDER BY created_at DESC`, [tenantId, ids]);
  const documents = await safeQuery(client, `SELECT case_id, extraction_status, field_confidence FROM case_documents WHERE tenant_id = $1 AND case_id = ANY($2::uuid[])`, [tenantId, ids]);
  const determinations = await safeQuery(client, `SELECT DISTINCT ON (case_id) case_id, outcome FROM licence_determinations WHERE tenant_id = $1 AND case_id = ANY($2::uuid[]) ORDER BY case_id, id DESC`, [tenantId, ids]);
  const overrides = await safeQuery(client, `SELECT case_id, system_recommendation, human_decision, rationale FROM override_records WHERE tenant_id = $1 AND case_id = ANY($2::uuid[]) ORDER BY created_at DESC`, [tenantId, ids]);
  const parties = await safeQuery(client, `SELECT case_id, COUNT(*)::int AS count FROM case_parties WHERE tenant_id = $1 AND case_id = ANY($2::uuid[]) GROUP BY case_id`, [tenantId, ids]);
  const scores = records.map(riskScore).filter((value) => value != null);
  const mean = scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null;
  const variance = scores.length ? scores.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / scores.length : null;
  const portfolio = { scores, mean, stddev: variance == null ? null : Math.sqrt(variance) };
  return records.map((record) => {
    const id = String(record.id);
    const evidence = {
      assessments: assessments.filter((item) => String(item.case_id) === id),
      screenings: screenings.filter((item) => String(item.case_id) === id),
      classifications: classifications.filter((item) => String(item.case_id) === id),
      documents: documents.filter((item) => String(item.case_id) === id),
      determination: determinations.find((item) => String(item.case_id) === id) || null,
      overrides: overrides.filter((item) => String(item.case_id) === id),
      partyCount: parties.find((item) => String(item.case_id) === id)?.count || 0
    };
    const evaluation = evaluate(record, evidence, portfolio);
    return { ...record, ...evaluation, evaluation };
  });
}

async function getCaseEvaluation(client, tenantId, record) {
  const [enriched] = await evaluateCases(client, tenantId, [record]);
  return enriched?.evaluation || null;
}

async function getRegisterAnalytics(client, tenantId, { periodStart, periodEnd } = {}) {
  const clauses = ['tenant_id = $1'];
  const params = [tenantId];
  if (periodStart) { params.push(periodStart); clauses.push(`created_at >= $${params.length}`); }
  if (periodEnd) { params.push(periodEnd); clauses.push(`created_at < ($${params.length}::date + INTERVAL '1 day')`); }
  const records = await safeQuery(client, `SELECT * FROM compliance_cases WHERE ${clauses.join(' AND ')} ORDER BY created_at`, params);
  const enriched = await evaluateCases(client, tenantId, records);
  const evaluations = enriched.map((item) => item.evaluation);
  const count = enriched.length;
  const countBy = (key) => evaluations.reduce((result, evaluation) => {
    const value = evaluation[key] ?? 'UNKNOWN';
    result[value] = (result[value] || 0) + 1;
    return result;
  }, {});
  const decided = records.filter((record) => record.decided_at && record.created_at).map((record) => (new Date(record.decided_at) - new Date(record.created_at)) / 36e5);
  const outcomeCount = (state) => records.filter((record) => String(record.state).toUpperCase() === state).length;
  const approved = outcomeCount('APPROVED');
  const blocked = outcomeCount('BLOCKED');
  const pending = records.filter((record) => !record.decided_at).length;
  const scores = evaluations.map((evaluation) => evaluation.risk_score).filter((value) => value != null);
  const gradeCounts = countBy('decision_quality_grade');
  const adherenceValues = evaluations.filter((evaluation) => evaluation.recommendation_adherence != null);
  const periodStartDate = periodStart ? new Date(periodStart) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const thisMonth = records.filter((record) => new Date(record.created_at) >= periodStartDate).length;
  const weekStart = new Date(Date.now() - 7 * 86400000);
  const thisWeek = records.filter((record) => new Date(record.created_at) >= weekStart).length;
  const monthly = {};
  records.forEach((record) => {
    const month = new Date(record.created_at).toISOString().slice(0, 7);
    monthly[month] ||= [];
    monthly[month].push(record);
  });
  const riskDistribution = {};
  evaluations.forEach((evaluation) => { riskDistribution[evaluation.risk_band || 'UNKNOWN'] = (riskDistribution[evaluation.risk_band || 'UNKNOWN'] || 0) + 1; });
  const agentMap = {};
  evaluations.flatMap((evaluation) => evaluation.agent_signals || []).forEach((agent) => {
    agentMap[agent.agent] ||= { agent: agent.agent, confidences: [], count: 0 };
    agentMap[agent.agent].count += 1;
    if (agent.confidence != null) agentMap[agent.agent].confidences.push(agent.confidence);
  });
  const agentPerformance = Object.values(agentMap).map((agent) => ({ agent: agent.agent, cases_run: agent.count, avg_confidence: agent.confidences.length ? agent.confidences.reduce((sum, value) => sum + value, 0) / agent.confidences.length : null, failure_rate: null }));
  const outliers = enriched.filter((item) => item.evaluation.outlier_list.length).map((item) => ({ id: item.id, case_id: item.id, case_ref: item.case_ref, flags: item.evaluation.outlier_flags, reasons: item.evaluation.outlier_list }));
  const partyRows = await safeQuery(client, `SELECT cp.case_id, p.legal_name, p.country_code FROM case_parties cp JOIN parties p ON p.id = cp.party_id AND p.tenant_id = cp.tenant_id WHERE cp.tenant_id = $1 AND cp.case_id = ANY($2::uuid[])`, [tenantId, records.map((record) => record.id)]);
  const riskByCase = new Map(enriched.map((item) => [String(item.id), item.evaluation.risk_score]));
  const destinationMap = {};
  records.forEach((record) => {
    const key = record.destination_country || 'UNKNOWN';
    destinationMap[key] ||= { country: key, scores: [], count: 0 };
    destinationMap[key].count += 1;
    const score = riskByCase.get(String(record.id));
    if (score != null) destinationMap[key].scores.push(score);
  });
  const partyMap = {};
  partyRows.forEach((row) => {
    const key = row.legal_name || 'UNKNOWN';
    partyMap[key] ||= { name: key, country: row.country_code || null, scores: [], cases: new Set() };
    partyMap[key].cases.add(String(row.case_id));
    const score = riskByCase.get(String(row.case_id));
    if (score != null) partyMap[key].scores.push(score);
  });
  const topRiskDestinations = Object.values(destinationMap).map((item) => ({ country: item.country, count: item.count, avg_risk: item.scores.length ? item.scores.reduce((sum, value) => sum + value, 0) / item.scores.length : null })).sort((a, b) => (b.avg_risk || 0) - (a.avg_risk || 0)).slice(0, 5);
  const topRiskParties = Object.values(partyMap).map((item) => ({ name: item.name, country: item.country, cases: item.cases.size, avg_risk: item.scores.length ? item.scores.reduce((sum, value) => sum + value, 0) / item.scores.length : null })).sort((a, b) => (b.avg_risk || 0) - (a.avg_risk || 0)).slice(0, 5);
  const averageRisk = scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null;
  const outcomeDistribution = { APPROVED: approved, BLOCKED: blocked, PENDING: pending, REJECTED: outcomeCount('REJECTED') };
  const recommendedActionStats = await safeQuery(
    `SELECT urgency, status, count(*)::int AS count
       FROM case_recommended_actions
      WHERE tenant_id = $1
      GROUP BY urgency, status`,
    [tenantId]
  );
  const recommendedActions = recommendedActionStats.reduce((result, row) => {
    result[row.urgency] ||= { open: 0, total: 0 };
    result[row.urgency].total += row.count;
    if (!['RESOLVED', 'DISMISSED', 'AUTO_CREATED_ICP'].includes(row.status)) result[row.urgency].open += row.count;
    return result;
  }, {});
  const trend = Object.entries(monthly).map(([month, monthRecords]) => {
    const monthScores = monthRecords.map((record) => riskScore(record)).filter((value) => value != null);
    return { month, avg_risk: monthScores.length ? monthScores.reduce((sum, value) => sum + value, 0) / monthScores.length : null, cases: monthRecords.length, approval_rate: monthRecords.length ? monthRecords.filter((record) => record.state === 'APPROVED').length / monthRecords.length : 0 };
  });
  return {
    period: { start: periodStart || null, end: periodEnd || null },
    volume: { total: count, total_cases: count, this_month: thisMonth, this_week: thisWeek, pending, pending_decisions: pending, approved, blocked },
    outcomes: outcomeDistribution,
    outcome_distribution: outcomeDistribution,
    risk: { mean: averageRisk, median: scores.sort((a, b) => a - b)[Math.floor(scores.length / 2)] || null, distribution: riskDistribution, monthly_trend: trend },
    risk_distribution: riskDistribution,
    quality_grades: gradeCounts,
    decision_quality: { mean_score: evaluations.length ? evaluations.reduce((sum, evaluation) => sum + evaluation.decision_quality_score, 0) / evaluations.length : null, grade_distribution: gradeCounts, adherence_rate: adherenceValues.length ? adherenceValues.filter((evaluation) => evaluation.recommendation_adherence).length / adherenceValues.length : null, override_count: adherenceValues.filter((evaluation) => evaluation.recommendation_adherence === false).length },
    agent_performance: agentPerformance,
    agent_summary: { performance: agentPerformance, agreement: countBy('agent_agreement') },
    top_risk_destinations: topRiskDestinations,
    top_risk_parties: topRiskParties,
    agents: agentPerformance,
    trends: trend,
    outliers,
    outlier_cases: outliers,
    cycle_time: { mean_hours: decided.length ? decided.reduce((sum, value) => sum + value, 0) / decided.length : null, sla_compliance_pct: decided.length ? (decided.filter((value) => value <= 72).length / decided.length) * 100 : null },
    portfolio: { total_cases: count, average_risk: averageRisk, average_cycle_hours: decided.length ? decided.reduce((sum, value) => sum + value, 0) / decided.length : null },
    recommended_actions: recommendedActions
  };
}

module.exports = { evaluateCases, getCaseEvaluation, getRegisterAnalytics };