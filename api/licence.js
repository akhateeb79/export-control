'use strict';

const { writeAudit } = require('./audit');
const { uuidV7 } = require('./db');
const { ApiError } = require('./errors');
const { invokeClassificationModel } = require('./classification');
const {
  calculateRisk,
  normaliseEndUse,
  normaliseEndUser,
  normaliseLicence,
  providerError
} = require('./licence-rules');
const { assertPermittedLanguage } = require('./output-language');

async function publishedAgent(client, code) {
  const result = await client.query(
    `SELECT id, agent_code, version_label, model_id, system_prompt, max_tokens,
            temperature, timeout_seconds, max_retries
       FROM agent_versions
      WHERE agent_code = $1 AND status = 'PUBLISHED'
      ORDER BY published_at DESC, id DESC
      LIMIT 1`,
    [code]
  );
  if (!result.rows[0]) throw providerError('AGENT_CONFIGURATION_UNAVAILABLE', `No published ${code} agent version exists`);
  return result.rows[0];
}

async function loadContext(client, { tenantId, caseId }) {
  const caseResult = await client.query(
    `SELECT c.*, destination.name_en AS destination_name, destination.ear_group,
            destination.diversion_risk,
            EXISTS (
              SELECT 1
                FROM country_embargo_programs cep
                JOIN embargo_programs ep ON ep.code = cep.program_code
               WHERE cep.country_code = c.destination_country
                 AND ep.is_comprehensive = TRUE
            ) AS comprehensive_embargo
       FROM compliance_cases c
       JOIN countries destination ON destination.code = c.destination_country
      WHERE c.id = $1 AND c.tenant_id = $2
      FOR UPDATE`,
    [caseId, tenantId]
  );
  if (!caseResult.rows[0]) throw new ApiError(404, 'NOT_FOUND');

  const parties = await client.query(
      `SELECT cp.party_role, p.id, p.legal_name, p.country_code, p.address,
              p.address_type, p.registration_no, p.incorporated_on, p.website
         FROM case_parties cp
         JOIN parties p ON p.id = cp.party_id AND p.tenant_id = cp.tenant_id
        WHERE cp.case_id = $1 AND cp.tenant_id = $2
        ORDER BY cp.party_role, p.legal_name`,
      [caseId, tenantId]
    );
  const owners = await client.query(
      `SELECT po.party_id, po.owner_name, po.ownership_pct, po.source
         FROM party_owners po
         JOIN case_parties cp ON cp.party_id = po.party_id AND cp.tenant_id = po.tenant_id
        WHERE cp.case_id = $1 AND cp.tenant_id = $2
        ORDER BY po.party_id, po.owner_name`,
      [caseId, tenantId]
    );
  const products = await client.query(
      `SELECT cp.product_id, p.part_number, p.name, p.description, p.specifications,
              p.origin_country, p.us_content_pct,
              classification.id AS classification_result_id, classification.status AS classification_status,
              classification.eccn, classification.is_ear99, classification.confidence AS classification_confidence,
              classification.reasoning AS classification_reasoning,
              classification.requires_revalidation, classification.requires_human_review
         FROM case_products cp
         JOIN products p ON p.id = cp.product_id AND p.tenant_id = cp.tenant_id
         LEFT JOIN LATERAL (
           SELECT cr.*
             FROM classification_results cr
            WHERE cr.case_id = cp.case_id AND cr.product_id = cp.product_id
              AND cr.tenant_id = cp.tenant_id
            ORDER BY cr.created_at DESC
            LIMIT 1
         ) classification ON TRUE
        WHERE cp.case_id = $1 AND cp.tenant_id = $2
        ORDER BY cp.created_at`,
      [caseId, tenantId]
    );
  // A COMPLIANCE_OFFICER may adjudicate a name-only fuzzy match as a false
  // positive. Once cleared, the hit must not keep driving downstream risk /
  // licence / recommendation. Exclude hits whose party+source carries a
  // FALSE_POSITIVE_CONFIRMED decision — the same predicate the re-screening
  // skip (orchestrator) and sanctions block (api/sanctions.js) already use.
  // Raw screening_results and the decisions themselves stay intact for audit.
  const screenings = await client.query(
      `SELECT DISTINCT ON (sr.party_id, sr.source_code, sr.matched_entry_id)
              sr.status, sr.top_score, sr.source_code, sr.list_version_id,
              sr.matched_entry_id, ls.is_blocking
         FROM screening_results sr
         JOIN list_sources ls ON ls.code = sr.source_code
        WHERE sr.case_id = $1 AND sr.tenant_id = $2
          AND (sr.status <> 'CLEAR' OR sr.top_score >= 85)
          AND NOT EXISTS (
            SELECT 1 FROM screening_review_decisions d
             WHERE d.case_id = sr.case_id AND d.party_id = sr.party_id
               AND d.source_code = sr.source_code
               AND d.decision = 'FALSE_POSITIVE_CONFIRMED')
        ORDER BY sr.party_id, sr.source_code, sr.matched_entry_id, sr.screened_at DESC
        LIMIT 40`,
      [caseId, tenantId]
    );
  const redFlags = await client.query(
      `SELECT rfr.flag_code, rfr.observation, rfr.resolution_status,
              lv.metadata->>'severity' AS severity
         FROM red_flag_records rfr
         LEFT JOIN lookup_values lv
           ON lv.type_code = 'RED_FLAG' AND lv.value_code = rfr.flag_code
        WHERE rfr.case_id = $1 AND rfr.tenant_id = $2
          AND rfr.resolution_status = 'OPEN'
        ORDER BY rfr.flag_code`,
      [caseId, tenantId]
    );
  const documents = await client.query(
      `SELECT id, document_type, extraction_status, extracted_fields,
              field_confidence, compliance_flags, confirmed_by
         FROM case_documents
        WHERE case_id = $1 AND tenant_id = $2
        ORDER BY id`,
      [caseId, tenantId]
    );
  // Whether sanctions screening actually ran for this case. Distinct from
  // `screenings.length`, which is the *unresolved* evidence after false
  // positives are filtered out — a fully-cleared case has run screening yet
  // carries zero unresolved hits.
  const screeningPerformed = await client.query(
      `SELECT EXISTS (
         SELECT 1 FROM screening_results
          WHERE case_id = $1 AND tenant_id = $2
       ) AS performed`,
      [caseId, tenantId]
    );
  const documentFlags = documents.rows.flatMap((document) => (
    Array.isArray(document.compliance_flags)
      ? document.compliance_flags.map((flag) => ({
        flag_code: `DOCUMENT_${String(flag.flag_type || 'FLAG').toUpperCase()}`,
        observation: flag.description || flag.source_text || 'Document compliance indicator',
        resolution_status: 'OPEN',
        severity: String(flag.severity || 'LOW').toUpperCase()
      }))
      : []
  ));
  return {
    caseRecord: caseResult.rows[0],
    country: {
      code: caseResult.rows[0].destination_country,
      name: caseResult.rows[0].destination_name,
      ear_group: caseResult.rows[0].ear_group,
      diversion_risk: caseResult.rows[0].diversion_risk,
      comprehensive_embargo: caseResult.rows[0].comprehensive_embargo
    },
    parties: parties.rows,
    owners: owners.rows,
    products: products.rows,
    screenings: screenings.rows,
    screeningPerformed: screeningPerformed.rows[0].performed,
    redFlags: [...redFlags.rows, ...documentFlags],
    documents: documents.rows
  };
}

async function loadRiskConfig(client) {
  const result = await client.query(
    `SELECT value_code, metadata->>'value' AS value
       FROM lookup_values
      WHERE type_code = 'RISK_WEIGHT' AND is_active = TRUE`
  );
  return Object.fromEntries(result.rows.map((row) => [row.value_code, Number(row.value)]));
}

async function loadExceptions(client) {
  const result = await client.query(
    `SELECT le.code, le.regime, le.name, le.full_text,
            lec.id AS condition_id, lec.sequence, lec.condition_text,
            lec.is_verifiable_automatically
       FROM licence_exceptions le
       LEFT JOIN licence_exception_conditions lec ON lec.exception_code = le.code
      WHERE le.regime = 'EAR'
      ORDER BY le.code, lec.sequence`
  );
  const exceptions = new Map();
  const conditions = [];
  for (const row of result.rows) {
    if (!exceptions.has(row.code)) {
      exceptions.set(row.code, {
        code: row.code,
        regime: row.regime,
        name: row.name,
        full_text: row.full_text,
        conditions: []
      });
    }
    if (row.condition_id !== null) {
      const condition = {
        id: Number(row.condition_id),
        exception_code: row.code,
        sequence: Number(row.sequence),
        condition_text: row.condition_text,
        is_verifiable_automatically: row.is_verifiable_automatically
      };
      exceptions.get(row.code).conditions.push(condition);
      conditions.push(condition);
    }
  }
  return { exceptions: [...exceptions.values()], conditions };
}

async function recordAssessment(client, {
  tenantId, caseId, type, agentVersionId, score, reasoning, signals,
  regulatoryBasis = null, catchallTriggered = null, requiresReview
}) {
  assertPermittedLanguage({ reasoning, signals });
  const result = await client.query(
    `INSERT INTO assessment_results (
       id, tenant_id, case_id, assessment_type, agent_version_id, score,
       reasoning, signals, regulatory_basis, catchall_triggered, requires_review
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (case_id, assessment_type)
     DO UPDATE SET
       agent_version_id = EXCLUDED.agent_version_id,
       score = EXCLUDED.score,
       reasoning = EXCLUDED.reasoning,
       signals = EXCLUDED.signals,
       regulatory_basis = EXCLUDED.regulatory_basis,
       catchall_triggered = EXCLUDED.catchall_triggered,
       requires_review = EXCLUDED.requires_review
     RETURNING id`,
    [
      uuidV7(), tenantId, caseId, type, agentVersionId, score, reasoning,
      JSON.stringify(signals), regulatoryBasis, catchallTriggered, requiresReview
    ]
  );
  await writeAudit(client, {
    tenantId,
    caseId,
    eventType: `${type}_ASSESSMENT_RECORDED`,
    actorType: 'AGENT',
    agentVersionId,
    afterState: {
      assessment_result_id: result.rows[0].id,
      assessment_type: type,
      score,
      requires_review: requiresReview,
      catchall_triggered: catchallTriggered
    },
    rationale: reasoning
  });
  return result.rows[0].id;
}

async function recordDetermination(client, {
  tenantId, caseId, agentVersionId, determination, assessmentSnapshots
}) {
  assertPermittedLanguage(determination);
  const determinationId = uuidV7();
  await client.query(
    `INSERT INTO licence_determinations (
       id, tenant_id, case_id, agent_version_id, outcome, exception_code,
       regulatory_basis, required_authority, reasoning
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      determinationId, tenantId, caseId, agentVersionId, determination.databaseOutcome,
      // Guard against model outputs exceeding column limits (exception_code
      // varchar(8), required_authority varchar(64)).
      determination.exceptionCode == null ? null : String(determination.exceptionCode).slice(0, 8),
      determination.regulatoryBasis,
      determination.requiredAuthority == null ? null : String(determination.requiredAuthority).slice(0, 64),
      determination.reasoning
    ]
  );
  for (const evaluation of determination.conditionEvaluations) {
    await client.query(
      `INSERT INTO licence_condition_evaluations (
         id, tenant_id, determination_id, condition_id, status, evidence
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [uuidV7(), tenantId, determinationId, evaluation.conditionId, evaluation.status, evaluation.evidence]
    );
  }
  await writeAudit(client, {
    tenantId,
    caseId,
    eventType: 'LICENCE_DETERMINATION_RECORDED',
    actorType: 'AGENT',
    agentVersionId,
    afterState: {
      determination_id: determinationId,
      outcome: determination.outcome,
      exception_code: determination.exceptionCode,
      catchall_override: determination.catchallOverride,
      condition_evaluations: determination.conditionEvaluations.map((evaluation) => ({
        condition_id: evaluation.conditionId,
        status: evaluation.status
      })),
      assessment_snapshots: assessmentSnapshots,
      required_documents: determination.requiredDocuments,
      confirmation_required_statement: determination.confirmationRequiredStatement
    },
    rationale: determination.reasoning
  });
  return determinationId;
}

function endUserInput(context) {
  return {
    receiving_parties: context.parties,
    beneficial_owners: context.owners,
    products: context.products.map((product) => ({
      name: product.name,
      description: product.description,
      specifications: product.specifications,
      classification: product.classification_status,
      eccn: product.eccn,
      is_ear99: product.is_ear99
    })),
    screening_results: context.screenings,
    open_red_flags: context.redFlags
  };
}

function endUseInput(context) {
  return {
    declared_end_use: context.caseRecord.stated_end_use,
    destination: context.country,
    incoterms: context.caseRecord.incoterms,
    planned_ship_date: context.caseRecord.planned_ship_date,
    parties: context.parties.map((party) => ({
      legal_name: party.legal_name,
      party_role: party.party_role,
      country_code: party.country_code
    })),
    products: context.products.map((product) => ({
      name: product.name,
      description: product.description,
      specifications: product.specifications,
      classification: product.classification_status,
      eccn: product.eccn,
      is_ear99: product.is_ear99
    }))
  };
}

async function getCaseResults(client, { tenantId, caseId }) {
  const assessments = await client.query(
    `SELECT ar.*, av.agent_code, av.version_label
       FROM assessment_results ar
       JOIN agent_versions av ON av.id = ar.agent_version_id
      WHERE ar.tenant_id = $1 AND ar.case_id = $2
      ORDER BY CASE ar.assessment_type WHEN 'END_USER' THEN 1 WHEN 'END_USE' THEN 2 ELSE 3 END`,
    [tenantId, caseId]
  );
  const determination = await client.query(
    `SELECT ld.*, av.version_label,
            CASE ld.outcome
              WHEN 'NLR' THEN 'NO_LICENCE_APPARENT'
              WHEN 'EXCEPTION' THEN 'EXCEPTION_AVAILABLE'
              WHEN 'REQUIRED' THEN 'LICENCE_REQUIRED'
              ELSE ld.outcome
            END AS result_outcome
       FROM licence_determinations ld
       JOIN agent_versions av ON av.id = ld.agent_version_id
      WHERE ld.tenant_id = $1 AND ld.case_id = $2
      ORDER BY ld.id DESC
      LIMIT 1`,
    [tenantId, caseId]
  );
  let conditionEvaluations = [];
  if (determination.rows[0]) {
    const evaluations = await client.query(
      `SELECT lce.condition_id, lce.status, lce.evidence,
              lec.exception_code, lec.sequence, lec.condition_text
         FROM licence_condition_evaluations lce
         JOIN licence_exception_conditions lec ON lec.id = lce.condition_id
        WHERE lce.tenant_id = $1 AND lce.determination_id = $2
        ORDER BY lec.exception_code, lec.sequence`,
      [tenantId, determination.rows[0].id]
    );
    conditionEvaluations = evaluations.rows;
  }
  return {
    assessments: assessments.rows,
    determination: determination.rows[0] || null,
    condition_evaluations: conditionEvaluations
  };
}

function createLicenceService({ config, modelClient }) {
  async function assessEndUserEndUse(client, { tenantId, caseId }) {
    const context = await loadContext(client, { tenantId, caseId });
    if (!context.parties.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties'] });
    if (!context.screeningPerformed) throw new ApiError(409, 'VALIDATION_FAILED', { fields: ['screening_results'] });
    if (!context.products.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['products'] });

    const [endUserAgent, endUseAgent] = await Promise.all([
      publishedAgent(client, 'END_USER'),
      publishedAgent(client, 'END_USE')
    ]);
    const [endUserRaw, endUseRaw] = await Promise.all([
      invokeClassificationModel(config, endUserAgent, endUserInput(context), modelClient),
      invokeClassificationModel(config, endUseAgent, endUseInput(context), modelClient)
    ]);
    const endUser = normaliseEndUser(endUserRaw);
    const endUse = normaliseEndUse(endUseRaw, context.caseRecord.stated_end_use);
    const endUserId = await recordAssessment(client, {
      tenantId, caseId, type: 'END_USER', agentVersionId: endUserAgent.id,
      score: endUser.score, reasoning: endUser.reasoning, signals: endUser.signals,
      requiresReview: endUser.requiresReview
    });
    const endUseId = await recordAssessment(client, {
      tenantId, caseId, type: 'END_USE', agentVersionId: endUseAgent.id,
      score: endUse.score, reasoning: endUse.reasoning, signals: endUse.signals,
      regulatoryBasis: endUse.catchallBasis,
      catchallTriggered: endUse.catchallTriggered ? 'TRIGGERED' : 'NOT_TRIGGERED',
      requiresReview: endUse.requiresReview
    });
    return {
      context,
      endUserAgent,
      endUseAgent,
      endUser,
      endUse,
      endUserId,
      endUseId
    };
  }

  async function assessRisk(client, {
    tenantId, caseId, context, endUser, endUse
  }) {
    const riskAgent = await publishedAgent(client, 'RISK');
    const risk = calculateRisk({
      ...context,
      endUser,
      endUse,
      config: await loadRiskConfig(client)
    });
    const riskId = await recordAssessment(client, {
      tenantId, caseId, type: 'RISK', agentVersionId: riskAgent.id,
      score: risk.score, reasoning: risk.reasoning, signals: risk.signals,
      regulatoryBasis: risk.hardBlock,
      requiresReview: risk.requiresReview
    });
    return { riskAgent, risk, riskId };
  }

  async function determineLicence(client, {
    tenantId, caseId, context, endUser, endUse, risk, endUserId, endUseId, riskId
  }) {
    const licenceAgent = await publishedAgent(client, 'LICENCE');
    const exceptionData = await loadExceptions(client);
    const classificationComplete = context.products.every((product) => (
      ['CLASSIFIED', 'EAR99'].includes(product.classification_status)
      && product.requires_revalidation === false
      && product.requires_human_review === false
    ));
    const controlled = context.products.some((product) => (
      product.classification_status === 'CLASSIFIED' && !product.is_ear99
    ));
    const evidenceReferences = new Set(context.documents
      .filter((document) => document.confirmed_by && document.extracted_fields)
      .map((document) => String(document.id).toLowerCase()));
    let determination;
    if (risk.hardBlock) {
      determination = {
        outcome: 'PROHIBITED',
        databaseOutcome: 'PROHIBITED',
        regulatoryBasis: risk.hardBlock,
        exceptionCode: null,
        conditionEvaluations: exceptionData.conditions.map((condition) => ({
          conditionId: condition.id,
          exceptionCode: condition.exception_code,
          status: 'UNVERIFIABLE',
          evidence: null
        })),
        catchallOverride: false,
        requiredAuthority: null,
        requiredDocuments: [],
        reasoning: `Deterministic hard rule ${risk.hardBlock} applies, so model-backed licence reasoning was not invoked.`,
        confirmationRequiredStatement: 'Compliance officer confirmation and documented disposition are required.'
      };
    } else {
      const licenceInput = {
        classifications: context.products.map((product) => ({
          product_id: product.product_id,
          status: product.classification_status,
          eccn: product.eccn,
          is_ear99: product.is_ear99,
          origin_country: product.origin_country
        })),
        destination: context.country,
        end_user_assessment: {
          score: endUser.score,
          reasoning: endUser.reasoning,
          signals: endUser.signals
        },
        end_use_assessment: {
          score: endUse.score,
          reasoning: endUse.reasoning,
          signals: endUse.signals,
          catchall_triggered: endUse.catchallTriggered,
          catchall_basis: endUse.catchallBasis
        },
        risk_assessment: {
          score: risk.score,
          reasoning: risk.reasoning,
          signals: risk.signals
        },
        screening_results: context.screenings,
        // Trim to keep the prompt within smaller-model token budgets. Exceptions
        // carry long regulatory full_text; the agent only needs code/name/summary.
        applicable_exceptions: (Array.isArray(exceptionData.exceptions) ? exceptionData.exceptions : [])
          .slice(0, 8)
          .map((exception) => ({
            code: exception.code,
            regime: exception.regime,
            name: exception.name,
            full_text: String(exception.full_text || '').slice(0, 400),
            conditions: Array.isArray(exception.conditions)
              ? exception.conditions.slice(0, 6).map((condition) => ({
                id: condition.id,
                sequence: condition.sequence,
                condition_text: String(condition.condition_text || '').slice(0, 200),
                is_verifiable_automatically: condition.is_verifiable_automatically
              }))
              : exception.conditions
          })),
        document_evidence: context.documents
          .filter((document) => evidenceReferences.has(String(document.id).toLowerCase()))
          .slice(0, 3)
          .map((document) => ({
            document_id: document.id,
            document_type: document.document_type,
            extracted_fields: document.extracted_fields
          }))
      };
      const licenceRaw = await invokeClassificationModel(config, licenceAgent, licenceInput, modelClient);
      determination = normaliseLicence(licenceRaw, {
        conditions: exceptionData.conditions,
        catchallTriggered: endUse.catchallTriggered,
        controlled,
        classificationComplete,
        evidenceReferences
      });
    }

    const determinationId = await recordDetermination(client, {
      tenantId,
      caseId,
      agentVersionId: licenceAgent.id,
      determination,
      assessmentSnapshots: {
        END_USER: { id: endUserId, score: endUser.score, reasoning: endUser.reasoning, signals: endUser.signals },
        END_USE: { id: endUseId, score: endUse.score, reasoning: endUse.reasoning, signals: endUse.signals },
        RISK: { id: riskId, score: risk.score, reasoning: risk.reasoning, signals: risk.signals }
      }
    });
    return {
      determination_id: determinationId,
      outcome: determination.outcome,
      catchall_override: determination.catchallOverride,
      assessment_scores: {
        END_USER: endUser.score,
        END_USE: endUse.score,
        RISK: risk.score
      },
      condition_evaluations: determination.conditionEvaluations.map((evaluation) => ({
        condition_id: evaluation.conditionId,
        status: evaluation.status,
        evidence: evaluation.evidence
      })),
      regulatory_basis: determination.regulatoryBasis,
      exception_code: determination.exceptionCode,
      required_authority: determination.requiredAuthority,
      required_documents: determination.requiredDocuments,
      reasoning: determination.reasoning,
      confirmation_required_statement: determination.confirmationRequiredStatement
    };
  }

  async function determine(client, { tenantId, caseId }) {
    const context = await loadContext(client, { tenantId, caseId });
    if (!context.parties.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties'] });
    if (!context.screeningPerformed) throw new ApiError(409, 'VALIDATION_FAILED', { fields: ['screening_results'] });
    if (!context.products.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['products'] });

    const endUserAgent = await publishedAgent(client, 'END_USER');
    const endUseAgent = await publishedAgent(client, 'END_USE');
    const riskAgent = await publishedAgent(client, 'RISK');
    const licenceAgent = await publishedAgent(client, 'LICENCE');

    const endUserRaw = await invokeClassificationModel(config, endUserAgent, endUserInput(context), modelClient);
    const endUser = normaliseEndUser(endUserRaw);
    const endUserId = await recordAssessment(client, {
      tenantId, caseId, type: 'END_USER', agentVersionId: endUserAgent.id,
      score: endUser.score, reasoning: endUser.reasoning, signals: endUser.signals,
      requiresReview: endUser.requiresReview
    });

    const endUseRaw = await invokeClassificationModel(config, endUseAgent, endUseInput(context), modelClient);
    const endUse = normaliseEndUse(endUseRaw, context.caseRecord.stated_end_use);
    const endUseId = await recordAssessment(client, {
      tenantId, caseId, type: 'END_USE', agentVersionId: endUseAgent.id,
      score: endUse.score, reasoning: endUse.reasoning, signals: endUse.signals,
      regulatoryBasis: endUse.catchallBasis,
      catchallTriggered: endUse.catchallTriggered ? 'TRIGGERED' : 'NOT_TRIGGERED',
      requiresReview: endUse.requiresReview
    });

    const risk = calculateRisk({
      ...context,
      endUser,
      endUse,
      config: await loadRiskConfig(client)
    });
    const riskId = await recordAssessment(client, {
      tenantId, caseId, type: 'RISK', agentVersionId: riskAgent.id,
      score: risk.score, reasoning: risk.reasoning, signals: risk.signals,
      regulatoryBasis: risk.hardBlock,
      requiresReview: risk.requiresReview
    });

    const exceptionData = await loadExceptions(client);
    const classificationComplete = context.products.every((product) => (
      ['CLASSIFIED', 'EAR99'].includes(product.classification_status)
      && product.requires_revalidation === false
      && product.requires_human_review === false
    ));
    const controlled = context.products.some((product) => (
      product.classification_status === 'CLASSIFIED' && !product.is_ear99
    ));
    const evidenceReferences = new Set(context.documents
      .filter((document) => document.confirmed_by && document.extracted_fields)
      .map((document) => String(document.id).toLowerCase()));
    let determination;
    if (risk.hardBlock) {
      determination = {
        outcome: 'PROHIBITED',
        databaseOutcome: 'PROHIBITED',
        regulatoryBasis: risk.hardBlock,
        exceptionCode: null,
        conditionEvaluations: exceptionData.conditions.map((condition) => ({
          conditionId: condition.id,
          exceptionCode: condition.exception_code,
          status: 'UNVERIFIABLE',
          evidence: null
        })),
        catchallOverride: false,
        requiredAuthority: null,
        requiredDocuments: [],
        reasoning: `Deterministic hard rule ${risk.hardBlock} applies, so model-backed licence reasoning was not invoked.`,
        confirmationRequiredStatement: 'Compliance officer confirmation and documented disposition are required.'
      };
    } else {
      const licenceInput = {
        classifications: context.products.map((product) => ({
          product_id: product.product_id,
          status: product.classification_status,
          eccn: product.eccn,
          is_ear99: product.is_ear99,
          origin_country: product.origin_country
        })),
        destination: context.country,
        end_user_assessment: {
          score: endUser.score,
          reasoning: endUser.reasoning,
          signals: endUser.signals
        },
        end_use_assessment: {
          score: endUse.score,
          reasoning: endUse.reasoning,
          signals: endUse.signals,
          catchall_triggered: endUse.catchallTriggered,
          catchall_basis: endUse.catchallBasis
        },
        risk_assessment: {
          score: risk.score,
          reasoning: risk.reasoning,
          signals: risk.signals
        },
        screening_results: context.screenings,
        // Trim to keep the prompt within smaller-model token budgets. Exceptions
        // carry long regulatory full_text; the agent only needs code/name/summary.
        applicable_exceptions: (Array.isArray(exceptionData.exceptions) ? exceptionData.exceptions : [])
          .slice(0, 8)
          .map((exception) => ({
            code: exception.code,
            regime: exception.regime,
            name: exception.name,
            full_text: String(exception.full_text || '').slice(0, 400),
            conditions: Array.isArray(exception.conditions)
              ? exception.conditions.slice(0, 6).map((condition) => ({
                id: condition.id,
                sequence: condition.sequence,
                condition_text: String(condition.condition_text || '').slice(0, 200),
                is_verifiable_automatically: condition.is_verifiable_automatically
              }))
              : exception.conditions
          })),
        document_evidence: context.documents
          .filter((document) => evidenceReferences.has(String(document.id).toLowerCase()))
          .slice(0, 3)
          .map((document) => ({
            document_id: document.id,
            document_type: document.document_type,
            extracted_fields: document.extracted_fields
          }))
      };
      const licenceRaw = await invokeClassificationModel(config, licenceAgent, licenceInput, modelClient);
      determination = normaliseLicence(licenceRaw, {
        conditions: exceptionData.conditions,
        catchallTriggered: endUse.catchallTriggered,
        controlled,
        classificationComplete,
        evidenceReferences
      });
    }

    const determinationId = await recordDetermination(client, {
      tenantId,
      caseId,
      agentVersionId: licenceAgent.id,
      determination,
      assessmentSnapshots: {
        END_USER: { id: endUserId, score: endUser.score, reasoning: endUser.reasoning, signals: endUser.signals },
        END_USE: { id: endUseId, score: endUse.score, reasoning: endUse.reasoning, signals: endUse.signals },
        RISK: { id: riskId, score: risk.score, reasoning: risk.reasoning, signals: risk.signals }
      }
    });
    return {
      determination_id: determinationId,
      outcome: determination.outcome,
      catchall_override: determination.catchallOverride,
      assessment_scores: {
        END_USER: endUser.score,
        END_USE: endUse.score,
        RISK: risk.score
      },
      condition_evaluations: determination.conditionEvaluations.map((evaluation) => ({
        condition_id: evaluation.conditionId,
        status: evaluation.status,
        evidence: evaluation.evidence
      })),
      regulatory_basis: determination.regulatoryBasis,
      exception_code: determination.exceptionCode,
      required_authority: determination.requiredAuthority,
      required_documents: determination.requiredDocuments,
      reasoning: determination.reasoning,
      confirmation_required_statement: determination.confirmationRequiredStatement
    };
  }

  return {
    determine,
    getCaseResults,
    assessEndUserEndUse,
    assessRisk,
    determineLicence
  };
}

module.exports = {
  createLicenceService,
  getCaseResults,
  loadExceptions,
  publishedAgent
};