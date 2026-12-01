'use strict';

const { assertPermittedLanguage } = require('./output-language');

function providerError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function score(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    throw providerError('MODEL_OUTPUT_INVALID', `${field} must be between 0 and 100`);
  }
  return number;
}

function text(value, field) {
  const result = String(value || '').trim();
  if (!result) throw providerError('MODEL_OUTPUT_INVALID', `${field} is required`);
  return result;
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function normaliseEndUser(output) {
  if (!output || typeof output !== 'object') throw providerError('MODEL_OUTPUT_INVALID', 'END_USER output must be an object');
  assertPermittedLanguage(output);
  const reasoning = text(output.reasoning, 'END_USER reasoning');
  return {
    score: score(output.concern_score, 'END_USER concern_score'),
    confidence: score(output.confidence_in_assessment, 'END_USER confidence_in_assessment'),
    reasoning,
    signals: {
      verified_facts: list(output.verified_facts),
      client_asserted_facts: list(output.client_asserted_facts),
      information_gaps: list(output.information_gaps),
      concerning_signals: list(output.concerning_signals),
      mitigating_signals: list(output.mitigating_signals),
      would_resolve_concern: list(output.would_resolve_concern),
      confidence_in_assessment: Number(output.confidence_in_assessment)
    },
    requiresReview: list(output.information_gaps).length > 0 || Number(output.confidence_in_assessment) < 70
  };
}

function normaliseEndUse(output, declaredEndUse) {
  if (!output || typeof output !== 'object') throw providerError('MODEL_OUTPUT_INVALID', 'END_USE output must be an object');
  assertPermittedLanguage(output);
  const reasoning = text(output.reasoning, 'END_USE reasoning');
  const verbatim = text(output.declared_end_use_verbatim, 'declared_end_use_verbatim');
  if (verbatim !== declaredEndUse || !reasoning.includes(declaredEndUse)) {
    throw providerError('MODEL_OUTPUT_INVALID', 'END_USE output must quote the declared end use verbatim in its reasoning');
  }
  const catchallTriggered = output.catchall_triggered === true;
  const catchallBasis = output.catchall_basis === null || output.catchall_basis === undefined
    ? null
    : String(output.catchall_basis).trim();
  if (catchallTriggered && !catchallBasis) {
    throw providerError('MODEL_OUTPUT_INVALID', 'A catch-all finding requires a regulatory basis');
  }
  return {
    score: score(output.plausibility_score, 'END_USE plausibility_score'),
    reasoning,
    catchallTriggered,
    catchallBasis,
    signals: {
      catchall_triggered: catchallTriggered,
      catchall_basis: catchallBasis,
      appears_to_be_intermediary: output.appears_to_be_intermediary === true,
      intermediary_basis: output.intermediary_basis || null,
      implausibility_signals: list(output.implausibility_signals),
      declared_end_use_verbatim: verbatim,
      would_resolve_concern: list(output.would_resolve_concern)
    },
    requiresReview: catchallTriggered
      || output.appears_to_be_intermediary === true
      || list(output.implausibility_signals).length > 0
  };
}

function requiredConfig(config, code) {
  const value = Number(config[code]);
  if (!Number.isFinite(value)) throw providerError('CONFIGURATION_ERROR', `Missing risk configuration ${code}`);
  return value;
}

function calculateRisk({ caseRecord, country, screenings, redFlags, endUser, endUse, config }) {
  const blockingScreening = screenings.some((entry) => entry.status === 'CONFIRMED_HIT' && entry.is_blocking);
  const hardRule = caseRecord.fired_rule_code
    || (blockingScreening ? 'RULE_1' : null)
    || (country.comprehensive_embargo ? 'RULE_2' : null);
  if (hardRule) {
    return {
      score: 100,
      hardBlock: hardRule,
      requiresReview: true,
      reasoning: `Deterministic hard rule ${hardRule} applies. Weighted scoring was not used because hard rules take precedence.`,
      signals: {
        hard_rule: hardRule,
        weighted_scoring_applied: false,
        end_user_score: endUser.score,
        end_use_score: endUse.score
      }
    };
  }

  const screeningSeverity = screenings.reduce((maximum, entry) => {
    const configured = requiredConfig(config, `SCREENING_${entry.status}`);
    return Math.max(maximum, configured);
  }, requiredConfig(config, 'SCREENING_CLEAR'));
  const redFlagSeverity = redFlags.reduce((maximum, entry) => {
    const severity = String(entry.severity || 'LOW').toUpperCase();
    return Math.max(maximum, requiredConfig(config, `RED_FLAG_${severity}`));
  }, 0);
  const destinationSeverity = Math.min(100, Math.max(0, Number(country.diversion_risk || 0) * 20));
  const components = {
    end_user: endUser.score,
    end_use: endUse.score,
    screening: screeningSeverity,
    red_flags: redFlagSeverity,
    destination: destinationSeverity
  };
  const weights = {
    end_user: requiredConfig(config, 'END_USER_COMPONENT'),
    end_use: requiredConfig(config, 'END_USE_COMPONENT'),
    screening: requiredConfig(config, 'SCREENING_COMPONENT'),
    red_flags: requiredConfig(config, 'RED_FLAGS_COMPONENT'),
    destination: requiredConfig(config, 'DESTINATION_COMPONENT')
  };
  const weightTotal = Object.values(weights).reduce((total, value) => total + value, 0);
  if (Math.abs(weightTotal - 1) > 0.0001) throw providerError('CONFIGURATION_ERROR', 'Risk component weights must sum to 1');
  const riskScore = Number(Object.entries(components)
    .reduce((total, [key, value]) => total + value * weights[key], 0)
    .toFixed(2));
  return {
    score: riskScore,
    hardBlock: null,
    requiresReview: riskScore >= 60 || endUser.requiresReview || endUse.requiresReview,
    reasoning: `Weighted risk scoring produced ${riskScore.toFixed(2)} from separately preserved assessment and transaction signals. No deterministic hard rule applied.`,
    signals: {
      hard_rule: null,
      weighted_scoring_applied: true,
      components,
      weights
    }
  };
}

function concreteEvidence(value, evidenceReferences = new Set()) {
  const evidence = String(value || '').trim();
  if (!evidence) return false;
  if (/\b(probabl|likel|assum|expect|may|might|could)\w*/i.test(evidence)) return false;
  const references = [...evidence.matchAll(/\[document:([0-9a-f-]{36})\]/gi)]
    .map((match) => match[1].toLowerCase());
  return references.length > 0
    && references.every((reference) => evidenceReferences.has(reference));
}

function normaliseLicence(output, {
  conditions, catchallTriggered, controlled, classificationComplete, evidenceReferences
}) {
  if (!output || typeof output !== 'object') throw providerError('MODEL_OUTPUT_INVALID', 'LICENCE output must be an object');
  assertPermittedLanguage(output);
  const allowedOutcomes = new Set(['NO_LICENCE_APPARENT', 'EXCEPTION_AVAILABLE', 'LICENCE_REQUIRED', 'PROHIBITED']);
  let outcome = String(output.outcome || '').toUpperCase();
  if (!allowedOutcomes.has(outcome)) throw providerError('MODEL_OUTPUT_INVALID', 'LICENCE outcome is invalid');

  const rawEvaluations = new Map();
  for (const evaluation of list(output.condition_evaluations)) {
    const conditionId = Number(evaluation.condition_id);
    if (!Number.isInteger(conditionId) || rawEvaluations.has(conditionId)) {
      throw providerError('MODEL_OUTPUT_INVALID', 'LICENCE condition evaluations contain an invalid or duplicate condition');
    }
    rawEvaluations.set(conditionId, evaluation);
  }
  const knownIds = new Set(conditions.map((condition) => Number(condition.id)));
  if ([...rawEvaluations.keys()].some((conditionId) => !knownIds.has(conditionId))) {
    throw providerError('MODEL_OUTPUT_INVALID', 'LICENCE output evaluated an unknown exception condition');
  }
  const conditionEvaluations = conditions.map((condition) => {
    const raw = rawEvaluations.get(Number(condition.id));
    let status = String(raw?.status || 'UNVERIFIABLE').toUpperCase();
    if (!['MET', 'UNMET', 'UNVERIFIABLE'].includes(status)) {
      throw providerError('MODEL_OUTPUT_INVALID', 'LICENCE condition status is invalid');
    }
    const evidence = String(raw?.evidence || '').trim();
    const proposedMet = status === 'MET';
    if (proposedMet && !concreteEvidence(evidence, evidenceReferences)) status = 'UNVERIFIABLE';
    return {
      conditionId: Number(condition.id),
      exceptionCode: condition.exception_code,
      status,
      evidence: proposedMet && status === 'UNVERIFIABLE' ? null : (evidence || null)
    };
  });

  let exceptionCode = output.exception_code ? String(output.exception_code).trim().toUpperCase() : null;
  const selectedConditions = exceptionCode
    ? conditionEvaluations.filter((evaluation) => evaluation.exceptionCode === exceptionCode)
    : [];
  const exceptionAvailable = Boolean(exceptionCode)
    && selectedConditions.length > 0
    && selectedConditions.every((evaluation) => evaluation.status === 'MET');
  let reasoning = text(output.reasoning, 'LICENCE reasoning');
  let catchallOverride = false;

  if (catchallTriggered) {
    outcome = 'LICENCE_REQUIRED';
    exceptionCode = null;
    catchallOverride = true;
    reasoning = `The END_USE assessment identified a catch-all trigger. Classification does not exempt this transaction, including where an item is EAR99 or unclassified. ${reasoning}`;
  } else if (outcome === 'EXCEPTION_AVAILABLE' && !exceptionAvailable) {
    outcome = 'LICENCE_REQUIRED';
    exceptionCode = null;
    reasoning = `The supplied exception cannot be treated as available because every condition was not evidenced as MET. ${reasoning}`;
  } else if (controlled && outcome === 'NO_LICENCE_APPARENT') {
    outcome = 'LICENCE_REQUIRED';
    exceptionCode = null;
    reasoning = `The item is controlled and no fully evidenced exception is available. ${reasoning}`;
  } else if (!classificationComplete && ['NO_LICENCE_APPARENT', 'EXCEPTION_AVAILABLE'].includes(outcome)) {
    outcome = 'LICENCE_REQUIRED';
    exceptionCode = null;
    reasoning = `Classification is incomplete, so a clearance-style licensing conclusion cannot be made. ${reasoning}`;
  } else if (outcome !== 'EXCEPTION_AVAILABLE') {
    exceptionCode = null;
  }

  const result = {
    outcome,
    databaseOutcome: {
      NO_LICENCE_APPARENT: 'NLR',
      EXCEPTION_AVAILABLE: 'EXCEPTION',
      LICENCE_REQUIRED: 'REQUIRED',
      PROHIBITED: 'PROHIBITED'
    }[outcome],
    regulatoryBasis: text(output.regulatory_basis, 'LICENCE regulatory_basis'),
    exceptionCode,
    conditionEvaluations,
    catchallOverride,
    requiredAuthority: output.required_authority ? String(output.required_authority).trim() : null,
    requiredDocuments: list(output.required_documents),
    reasoning,
    confirmationRequiredStatement: text(output.confirmation_required_statement, 'confirmation_required_statement')
  };
  assertPermittedLanguage(result);
  return result;
}

module.exports = {
  calculateRisk,
  normaliseEndUse,
  normaliseEndUser,
  normaliseLicence,
  providerError
};