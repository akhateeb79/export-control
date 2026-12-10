'use strict';

const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { productFingerprint } = require('./classification');
const { hasComprehensiveEmbargo, hasLicenceRecord } = require('./sanctions');
const { ApiError, asyncHandler } = require('./errors');
const { assertSystemTransition, findTransition, guardPasses } = require('./workflow');
const { writeAudit } = require('./audit');
const { loadCaseDossier, renderCaseDossierPdf } = require('../src/services/caseDossierService');
const { renderCaseRegisterPdf } = require('../src/services/caseRegisterPdfService');
const {
  extractText,
  publishedDocumentAgent,
  averageConfidence
} = require('./documents');
const { extractDocumentFields } = require('./services/documentExtraction');
const { evaluateCases, getCaseEvaluation, getRegisterAnalytics } = require('../src/services/caseEvaluationService');

const COUNTRY_NAME_TO_ISO = {
  'united arab emirates': 'AE', 'uae': 'AE', 'saudi arabia': 'SA', 'ksa': 'SA',
  'kingdom of saudi arabia': 'SA', 'oman': 'OM', 'sultanate of oman': 'OM',
  'qatar': 'QA', 'kuwait': 'KW', 'bahrain': 'BH', 'jordan': 'JO', 'egypt': 'EG',
  'iraq': 'IQ', 'iran': 'IR', 'israel': 'IL', 'syria': 'SY', 'lebanon': 'LB',
  'yemen': 'YE', 'libya': 'LY', 'morocco': 'MA', 'algeria': 'DZ', 'tunisia': 'TN',
  'united states': 'US', 'usa': 'US', 'united states of america': 'US', 'u.s.a.': 'US',
  'united kingdom': 'GB', 'uk': 'GB', 'great britain': 'GB',
  'germany': 'DE', 'france': 'FR', 'italy': 'IT', 'spain': 'ES', 'netherlands': 'NL',
  'belgium': 'BE', 'switzerland': 'CH', 'austria': 'AT', 'sweden': 'SE', 'norway': 'NO',
  'denmark': 'DK', 'poland': 'PL', 'russia': 'RU', 'ukraine': 'UA', 'turkey': 'TR',
  'turkiye': 'TR', 'china': 'CN', "people's republic of china": 'CN', 'prc': 'CN',
  'japan': 'JP', 'india': 'IN', 'pakistan': 'PK', 'singapore': 'SG', 'malaysia': 'MY',
  'indonesia': 'ID', 'south korea': 'KR', 'korea': 'KR', 'australia': 'AU',
  'canada': 'CA', 'brazil': 'BR', 'south africa': 'ZA', 'nigeria': 'NG',
};
function toIsoCountryCode(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^[A-Z]{2}$/i.test(s)) return s.toUpperCase().slice(0, 2);
  return COUNTRY_NAME_TO_ISO[s.toLowerCase()] || '';
}

const CASE_ROLES = ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'API_CLIENT', 'SUPER_ADMIN'];
const CASE_READ_ROLES = [...CASE_ROLES, 'COMPLIANCE_VIEWER'];
const INTAKE_ROLES = ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'API_CLIENT'];
const intakeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 }
});
const INTAKE_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.docx']);
const PARTY_ROLES = new Set(['EXPORTER', 'CONSIGNEE', 'END_USER', 'ULTIMATE_CONSIGNEE']);

function intakeUploadMiddleware(request, response, next) {
  intakeUpload.single('file')(request, response, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, 'DOCUMENT_TOO_LARGE'));
    return next(error);
  });
}

function extractionFailure(error) {
  const code = error?.code;
  if (['DOCUMENT_TEXT_EMPTY', 'DOCUMENT_OCR_FAILED', 'DOCUMENT_PARSE_FAILED', 'DOCUMENT_ENCRYPTED', 'DOCUMENT_TOO_LARGE', 'EXTRACTION_PARTIAL'].includes(code)) {
    return { code, reason: error.details?.message || error.message };
  }
  if (code === 'AGENT_CONFIGURATION_UNAVAILABLE') {
    return { code: 'AGENT_CONFIG_ERROR', reason: 'No active document extraction agent is configured.' };
  }
  if (code === 'MODEL_OUTPUT_INVALID') {
    return { code: 'AGENT_PARSE_ERROR', reason: 'The extraction agent returned an unexpected result.' };
  }
  if (error instanceof SyntaxError) {
    return { code: 'AGENT_PARSE_ERROR', reason: 'The extraction agent returned invalid JSON.' };
  }
  if (code === 'MODEL_TIMEOUT' || code === 'MODEL_PROVIDER_FAILED' || code === 'MODEL_PROVIDER_UNAVAILABLE') {
    return { code: 'AGENT_MODEL_ERROR', reason: 'The extraction model could not complete the request.' };
  }
  return { code: 'AGENT_MODEL_ERROR', reason: 'The extraction service could not process the document.' };
}

function normaliseCompanyName(value) {
  return String(value || '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\b(llc|ltd|limited|inc|company|co)\b/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(left, right) {
  const a = [...left];
  const b = [...right];
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let row = 1; row <= a.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= b.length; column += 1) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1)
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[b.length];
}

function fuzzyMatch(left, right) {
  const a = normaliseCompanyName(left);
  const b = normaliseCompanyName(right);
  if (!a || !b) return false;
  const distance = levenshtein(a, b);
  return ((Math.max(a.length, b.length) - distance) / Math.max(a.length, b.length)) >= 0.8;
}

function fieldValue(fields, field) {
  return fields.find((item) => item.field === field)?.value || '';
}

function fieldObject(fields) {
  return Object.fromEntries(fields.map((item) => [item.field, item.value]));
}

async function nextCaseReference(client, tenantId, tenantName) {
  const prefix = normaliseCompanyName(tenantName).replace(/\s/g, '').slice(0, 4).toUpperCase() || 'CASE';
  const year = new Date().getUTCFullYear();
  const result = await client.query(
    `SELECT COUNT(*)::int AS count FROM compliance_cases
      WHERE tenant_id = $1 AND case_ref LIKE $2`,
    [tenantId, `${prefix}-${year}-%`]
  );
  let sequence = Number(result.rows[0]?.count || 0) + 1;
  let reference = `${prefix}-${year}-${String(sequence).padStart(4, '0')}`;
  while ((await client.query(
    `SELECT 1 FROM compliance_cases WHERE tenant_id = $1 AND case_ref = $2`,
    [tenantId, reference]
  )).rows[0]) {
    sequence += 1;
    reference = `${prefix}-${year}-${String(sequence).padStart(4, '0')}`;
  }
  return reference;
}

function intakeValidation({ duplicateDocument, duplicateInvoice, exporterName, tenantCompanyName, shipDate }) {
  const exporterNameMatch = !exporterName || fuzzyMatch(exporterName, tenantCompanyName);
  return {
    duplicate_document: duplicateDocument || null,
    duplicate_invoice: duplicateInvoice || null,
    exporter_name_match: exporterNameMatch,
    tenant_company_name: tenantCompanyName,
    ship_date: shipDate || null
  };
}

function caseRouter({ middleware, config, classifier, licence, orchestrator, modelClient }) {
  const router = express.Router();
  const requireIntakeRole = (request, response, next) => {
    const tenantScopedSuperAdmin = request.auth.role === 'SUPER_ADMIN' && request.auth.tenant_id != null;
    if (!INTAKE_ROLES.includes(request.auth.role) && !tenantScopedSuperAdmin) {
      return next(new ApiError(403, 'PERMISSION_DENIED'));
    }
    next();
  };
  const chain = (roles, agentCode, roleGuard = middleware.requireRoles(roles)) => [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    (request, response, next) => {
      request.requiredAgent = agentCode;
      next();
    },
    middleware.entitlement,
    roleGuard
  ];
  const registryChain = [
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(CASE_ROLES)
  ];

  router.post('/intake-document', intakeUploadMiddleware, ...chain(INTAKE_ROLES, 'DOCUMENT', requireIntakeRole), asyncHandler(async (request, response, next) => {
    if (!request.file) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['file'] });
    const filename = String(request.file.originalname || '');
    const extension = filename.toLowerCase().slice(filename.lastIndexOf('.'));
    const mimeType = String(request.file.mimetype || '').toLowerCase();
    const supportedMime = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (!INTAKE_EXTENSIONS.has(extension) || (mimeType && !supportedMime.includes(mimeType))) {
      throw new ApiError(400, 'UNSUPPORTED_DOCUMENT_FORMAT', { supported: [...INTAKE_EXTENSIONS] });
    }

    const client = response.locals.dbClient;
    const tenantResult = await client.query(
      `SELECT COALESCE(company_name, name, '') AS company_name
         FROM tenants
        WHERE id = $1`,
      [request.auth.tenant_id]
    );
    const tenantCompanyName = tenantResult.rows[0]?.company_name || '';
    const fileHash = crypto.createHash('sha256').update(request.file.buffer).digest('hex');
    const duplicateDocumentResult = await client.query(
      `SELECT c.case_ref, cd.created_at AS uploaded_at
         FROM case_documents cd
         JOIN compliance_cases c ON c.id = cd.case_id AND c.tenant_id = cd.tenant_id
        WHERE cd.tenant_id = $1 AND cd.file_hash = $2
        ORDER BY cd.created_at DESC
        LIMIT 1`,
      [request.auth.tenant_id, fileHash]
    );
    const duplicateDocument = duplicateDocumentResult.rows[0] || null;
    const caseId = crypto.randomUUID();
    const caseRef = await nextCaseReference(client, request.auth.tenant_id, tenantCompanyName);
    const retentionYears = response.locals.subscription.retention_years;
    await client.query(
      `INSERT INTO compliance_cases (
         id, tenant_id, case_ref, state, destination_country, stated_end_use,
         retention_until
       ) VALUES ($1, $2, $3, 'DRAFT', 'JO', 'PENDING DOCUMENT REVIEW',
                 (CURRENT_DATE + make_interval(years => $4::int))::date)`,
      [caseId, request.auth.tenant_id, caseRef, retentionYears]
    );

    const documentId = crypto.randomUUID();
    await client.query(
      `INSERT INTO case_documents (
         id, tenant_id, case_id, document_type, storage_key, original_filename,
         mime_type, size_bytes, content, file_hash, extraction_status, uploaded_by
       ) VALUES ($1, $2, $3, 'COMMERCIAL_DOCUMENT', $4, $5, $6, $7, $8, $9, 'UPLOADED', $10)`,
      [
        documentId, request.auth.tenant_id, caseId, `database:${documentId}`,
        filename, mimeType || 'application/octet-stream', request.file.size,
        request.file.buffer, fileHash, request.auth.user_id
      ]
    );

    let fields = [];
    let extractionAgent = null;
    let extractionError = null;
    let failureCode = null;
    let failureReason = null;
    let extractionAttempts = [];
    let extractionRetryUsed = false;
    let extractedDocument = null;
    let lineItems = [];
    let complianceFlags = [];
    let detectedDocumentType = null;
    let detectedLanguages = [];
    let lineItemCountMismatch = false;
    await client.query('SAVEPOINT before_extraction');
    try {
      const document = {
        content: request.file.buffer,
        mime_type: mimeType,
        original_filename: filename
      };
      const text = await extractText(document);
      if (!text) throw new ApiError(422, 'DOCUMENT_TEXT_EMPTY');
      extractionAgent = await publishedDocumentAgent(client);
      const input = {
        document_text: text,
        original_filename: filename,
        document_type: 'COMMERCIAL_DOCUMENT'
      };
      const extraction = await extractDocumentFields({
        agent: extractionAgent,
        input,
        config,
        modelClient
      });
      fields = extraction.fields;
      extractedDocument = extraction.document;
      lineItems = extraction.line_items || [];
      complianceFlags = extraction.compliance_flags || [];
      detectedDocumentType = extraction.document_type;
      detectedLanguages = extraction.document_language || [];
      lineItemCountMismatch = extraction.line_item_count_mismatch === true;
      extractionAttempts = extraction.attempts;
      extractionRetryUsed = extraction.retry_used;
      const confidence = averageConfidence(fields);
      await client.query(
        `UPDATE case_documents
            SET extracted_fields = $4::jsonb,
                extracted_line_items = $5::jsonb,
                extracted_document = $6::jsonb,
                compliance_flags = $7::jsonb,
                detected_document_type = $8,
                detected_languages = $9::jsonb,
                field_confidence = $10::jsonb,
                extraction_agent_version_id = $11,
                extraction_confidence_avg = $12,
                extraction_status = 'EXTRACTED'
          WHERE tenant_id = $1 AND case_id = $2 AND id = $3`,
        [
          request.auth.tenant_id, caseId, documentId, JSON.stringify(fields),
          JSON.stringify(lineItems),
          JSON.stringify(extractedDocument || {}),
          JSON.stringify(complianceFlags),
          detectedDocumentType,
          JSON.stringify(detectedLanguages),
          JSON.stringify(Object.fromEntries(fields.map((field) => [field.field, field.confidence_score]))),
          extractionAgent.id, confidence
        ]
      );
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT before_extraction');
      const failure = extractionFailure(error);
      extractionError = failure.code;
      failureCode = failure.code;
      failureReason = error?.details?.message || failure.reason;
      extractionAttempts = error?.details?.attempts || extractionAttempts;
      const failureDetail = {
        case_id: caseId,
        document_id: documentId,
        file_type: mimeType || extension.slice(1) || 'unknown',
        failure_code: failureCode,
        failure_reason: String(error?.details?.message || error?.message || failureReason),
        file_size_bytes: request.file.size,
        agent_version_id: extractionAgent?.id || null,
        attempts: extractionAttempts
      };
      console.error('DOCUMENT_EXTRACTION_FAILED', JSON.stringify(failureDetail));
      await client.query(
        `UPDATE case_documents SET extraction_status = 'FAILED'
          WHERE tenant_id = $1 AND case_id = $2 AND id = $3`,
        [request.auth.tenant_id, caseId, documentId]
      );
    }
    const extractionStatus = extractionError
      ? 'FAILED'
      : fields.length < 3
        ? 'PARTIAL'
        : 'SUCCESS';
    if (!extractionError && extractionStatus === 'PARTIAL') {
      failureCode = 'EXTRACTION_PARTIAL';
      failureReason = `Only ${fields.length} fields were extracted from the document.`;
    }

    const invoiceNumber = fieldValue(fields, 'invoice_number');
    if (invoiceNumber) {
      await client.query(
        `UPDATE compliance_cases SET invoice_number = $3
          WHERE tenant_id = $1 AND id = $2`,
        [request.auth.tenant_id, caseId, invoiceNumber]
      );
    }
    const duplicateInvoiceResult = invoiceNumber
      ? await client.query(
        `SELECT case_ref, created_at AS submitted_at
           FROM compliance_cases
          WHERE tenant_id = $1 AND invoice_number = $2 AND id <> $3
          ORDER BY created_at DESC
          LIMIT 1`,
        [request.auth.tenant_id, invoiceNumber, caseId]
      )
      : { rows: [] };
    const duplicateInvoice = duplicateInvoiceResult.rows[0] || null;
    const validation = intakeValidation({
      duplicateDocument,
      duplicateInvoice,
      exporterName: fieldValue(fields, 'exporter_name'),
      tenantCompanyName,
      shipDate: fieldValue(fields, 'ship_date')
    });
    const confidence = averageConfidence(fields);

    response.locals.result = {
      status: 201,
      body: {
        case_id: caseId,
        case_ref: caseRef,
        document_id: documentId,
        extracted_fields: fields,
        document: extractedDocument || {},
        document_type: detectedDocumentType,
        document_language: detectedLanguages,
        line_items: lineItems,
        line_item_count: lineItems.length,
        compliance_flags: complianceFlags,
        line_item_count_mismatch: lineItemCountMismatch,
        extraction_status: extractionStatus,
        failure_code: failureCode,
        failure_reason: failureReason,
        extraction_field_count: fields.length,
        extraction_error: extractionError,
        extraction_confidence_avg: confidence,
        validation
      }
    };
    response.locals.auditEvents = [
      {
        caseId,
        eventType: 'CASE_CREATED',
        afterState: { state: 'DRAFT', intake: 'DOCUMENT_FIRST', case_ref: caseRef }
      },
      {
        caseId,
        eventType: 'CASE_DOCUMENT_UPLOADED',
        afterState: {
          document_id: documentId,
          file_hash: fileHash,
          original_filename: filename,
          size_bytes: request.file.size
        }
      },
      ...(lineItemCountMismatch ? [{
        caseId,
        eventType: 'DOCUMENT_LINE_ITEM_COUNT_MISMATCH',
        actorType: 'SYSTEM',
        agentVersionId: extractionAgent?.id || null,
        afterState: {
          document_id: documentId,
          reported_line_item_count: extractionResult?.document?.reported_line_item_count || null,
          extracted_line_item_count: lineItems.length
        },
        rationale: 'The document-reported line-item count differs from the number of valid extracted line items; manual review is required.'
      }] : []),
      ...(extractionError ? [{
        caseId,
        eventType: 'DOCUMENT_EXTRACTION_FAILED',
        actorType: 'SYSTEM',
        agentVersionId: extractionAgent?.id || null,
        afterState: {
          detail: {
            case_id: caseId,
            document_id: documentId,
            file_type: mimeType || extension.slice(1) || 'unknown',
            failure_code: failureCode,
            failure_reason: failureReason,
            file_size_bytes: request.file.size,
             agent_version_id: extractionAgent?.id || null,
             attempts: extractionAttempts
          }
        },
        rationale: failureReason
      }] : extractionRetryUsed ? [{
        caseId,
        eventType: 'EXTRACTION_RETRY_SUCCESS',
        actorType: 'SYSTEM',
        agentVersionId: extractionAgent.id,
        afterState: {
          document_id: documentId,
          agent_version_id: extractionAgent.id,
          attempts: extractionAttempts
        },
        rationale: 'The extraction agent returned an invalid response on the first attempt and succeeded after a bounded retry.'
      }, {
        caseId,
        eventType: 'DOCUMENT_EXTRACTION',
        agentVersionId: extractionAgent.id,
        afterState: {
          document_id: documentId,
          agent_version_id: extractionAgent.id,
          field_count: fields.length,
          extraction_confidence_avg: confidence,
          attempts: extractionAttempts
        },
        rationale: 'AI-generated extraction. Compliance Officer review is required before use in a compliance decision.'
      }] : extractionAgent ? [{
        caseId,
        eventType: 'DOCUMENT_EXTRACTION',
        agentVersionId: extractionAgent.id,
        afterState: {
          document_id: documentId,
          agent_version_id: extractionAgent.id,
          field_count: fields.length,
          extraction_confidence_avg: confidence,
          attempts: extractionAttempts
        },
        rationale: 'AI-generated extraction. Compliance Officer review is required before use in a compliance decision.'
      }] : [])
    ];
    next();
  }), middleware.finalize);

  function registryFilters(request) {
    const params = [request.auth.tenant_id];
    const clauses = ['c.tenant_id = $1'];
    // Archived cases are hidden from the registry unless explicitly requested.
    if (String(request.query.include_archived) !== 'true') {
      clauses.push('c.archived_at IS NULL');
    }
    if (request.query.q) {
      params.push(`%${String(request.query.q).trim()}%`);
      const placeholder = `$${params.length}`;
      clauses.push(`(
        c.case_ref ILIKE ${placeholder}
        OR c.destination_country ILIKE ${placeholder}
        OR EXISTS (
          SELECT 1 FROM case_products cpq
          JOIN products pq ON pq.id = cpq.product_id AND pq.tenant_id = cpq.tenant_id
          WHERE cpq.case_id = c.id AND cpq.tenant_id = c.tenant_id
            AND (pq.name ILIKE ${placeholder} OR pq.description ILIKE ${placeholder})
        )
        OR EXISTS (
          SELECT 1 FROM classification_results crq
          WHERE crq.case_id = c.id AND crq.tenant_id = c.tenant_id
            AND crq.eccn ILIKE ${placeholder}
        )
      )`);
    }
    if (request.query.eccn_prefix) {
      params.push(`${String(request.query.eccn_prefix).trim()}%`);
      clauses.push(`EXISTS (
        SELECT 1 FROM classification_results crp
        WHERE crp.case_id = c.id AND crp.tenant_id = c.tenant_id
          AND crp.eccn ILIKE $${params.length}
      )`);
    }
    return { params, where: `WHERE ${clauses.join(' AND ')}` };
  }

  async function registryRows(client, request, { paged = true } = {}) {
    const { params, where } = registryFilters(request);
    const count = await client.query(
      `SELECT COUNT(*)::int AS total
         FROM compliance_cases c
        ${where}`,
      params
    );
    const dataParams = [...params];
    const result = await client.query(
      `SELECT c.id, c.case_ref, c.state, c.destination_country, c.overall_risk,
              c.created_at, c.decided_at,
              COUNT(DISTINCT cp.party_id)::int AS party_count,
              COALESCE(string_agg(DISTINCT p.name, '; '), '') AS product,
              COALESCE(string_agg(DISTINCT COALESCE(cr.eccn, CASE WHEN cr.is_ear99 THEN 'EAR99' END), ', '), '') AS eccn,
              CASE WHEN c.decided_at IS NULL THEN NULL
                   ELSE ROUND(EXTRACT(EPOCH FROM (c.decided_at - c.created_at)) / 86400.0, 1)
              END AS cycle_time_days
         FROM compliance_cases c
         LEFT JOIN case_parties cp ON cp.case_id = c.id AND cp.tenant_id = c.tenant_id
         LEFT JOIN case_products cpx ON cpx.case_id = c.id AND cpx.tenant_id = c.tenant_id
         LEFT JOIN products p ON p.id = cpx.product_id AND p.tenant_id = c.tenant_id
         LEFT JOIN classification_results cr ON cr.case_id = c.id AND cr.tenant_id = c.tenant_id
        ${where}
        GROUP BY c.id
         ORDER BY c.created_at DESC`,
      dataParams
    );
    const enrichedCases = await evaluateCases(client, request.auth.tenant_id, result.rows);
    const filteredCases = enrichedCases.filter((item) => {
      const evaluation = item.evaluation || {};
      if (request.query.risk_band && evaluation.risk_band !== String(request.query.risk_band).toUpperCase()) return false;
      if (request.query.decision_quality_grade && evaluation.decision_quality_grade !== String(request.query.decision_quality_grade).toUpperCase()) return false;
      if (request.query.agent_agreement && evaluation.agent_agreement !== String(request.query.agent_agreement).toUpperCase()) return false;
      if (request.query.has_outlier_flags != null && Boolean(Object.values(evaluation.outlier_flags || {}).some(Boolean)) !== (String(request.query.has_outlier_flags) === 'true')) return false;
      if (request.query.recommendation_adherence != null && String(evaluation.recommendation_adherence) !== String(request.query.recommendation_adherence)) return false;
      return true;
    });
    const page = paged ? Math.max(1, Number.parseInt(request.query.page || '1', 10)) : 1;
    const pageSize = paged ? Math.min(25, Math.max(1, Number.parseInt(request.query.page_size || '25', 10))) : filteredCases.length;
    const cases = paged ? filteredCases.slice((page - 1) * pageSize, page * pageSize) : filteredCases;
    return {
      page,
      page_size: pageSize,
      total_count: filteredCases.length,
      cases
    };
  }

  async function abortBinary(response) {
    const client = response.locals.dbClient;
    if (!client) return;
    try { await client.query('ROLLBACK'); } catch { /* the connection may already be closed */ }
    client.release();
    response.locals.dbClient = null;
  }

  router.post('/', ...chain(CASE_ROLES), asyncHandler(async (request, response, next) => {
    const {
      case_ref: caseRef,
      destination_country: destinationCountry,
      stated_end_use: statedEndUse,
      incoterms,
      planned_ship_date: plannedShipDate,
      parties,
      products = []
    } = request.body || {};
    if (!caseRef || !destinationCountry || !statedEndUse || !Array.isArray(parties) || !parties.length) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['case_ref', 'destination_country', 'stated_end_use', 'parties'] });
    }
    const client = response.locals.dbClient;
    const country = await client.query(`SELECT 1 FROM countries WHERE code = $1 AND is_active = TRUE`, [destinationCountry]);
    if (!country.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['destination_country'] });
    const partyIds = [...new Set(parties.map((party) => party.party_id))];
    if (partyIds.length !== parties.length || partyIds.some((id) => !id) || parties.some((party) => !party.party_role)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties'] });
    }
    const existingParties = await client.query(`SELECT id FROM parties WHERE id = ANY($1::uuid[])`, [partyIds]);
    if (existingParties.rowCount !== partyIds.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties'] });

    if (!Array.isArray(products)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['products'] });
    const caseId = crypto.randomUUID();
    const retentionYears = response.locals.subscription.retention_years;
    await client.query(
      `INSERT INTO compliance_cases (
         id, tenant_id, case_ref, state, destination_country, stated_end_use,
         incoterms, planned_ship_date, retention_until
       ) VALUES ($1, $2, $3, 'DRAFT', $4, $5, $6, $7, (CURRENT_DATE + make_interval(years => $8::int))::date)`,
      [caseId, request.auth.tenant_id, caseRef, destinationCountry, statedEndUse, incoterms || null, plannedShipDate || null, retentionYears]
    );
    for (const party of parties) {
      await client.query(
        `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
         VALUES ($1, $2, $3, $4, $5)`,
        [crypto.randomUUID(), request.auth.tenant_id, caseId, party.party_id, party.party_role]
      );
    }
    const productIds = [];
    for (const product of products) {
      let resolvedProductId;
      let productSnapshot;
      if (product?.product_id) {
        const catalogueProduct = await client.query(
          `SELECT id, name, description, specifications, origin_country, us_content_pct
             FROM products
            WHERE id = $1 AND tenant_id = $2`,
          [product.product_id, request.auth.tenant_id]
        );
        if (!catalogueProduct.rows[0]) {
          throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['products.product_id'] });
        }
        const existingProduct = catalogueProduct.rows[0];
        resolvedProductId = existingProduct.id;
        productSnapshot = {
          name: existingProduct.name,
          description: existingProduct.description,
          specifications: existingProduct.specifications || {},
          origin_country: existingProduct.origin_country || null,
          us_content_pct: existingProduct.us_content_pct ?? null
        };
      } else {
        if (!product?.name || !product?.description) {
          throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['products.name', 'products.description'] });
        }
        const fingerprint = productFingerprint(product);
        const productId = crypto.randomUUID();
        const catalogueProduct = await client.query(
          `INSERT INTO products (
             id, tenant_id, part_number, name, description, specifications,
             origin_country, us_content_pct, product_fingerprint
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (tenant_id, product_fingerprint) WHERE product_fingerprint IS NOT NULL
           DO UPDATE SET name = products.name
           RETURNING id`,
          [
            productId, request.auth.tenant_id, product.part_number || null, product.name, product.description,
            JSON.stringify(product.specifications || {}), product.origin_country || null,
            product.us_content_pct ?? null, fingerprint
          ]
        );
        resolvedProductId = catalogueProduct.rows[0].id;
        productSnapshot = {
          name: product.name,
          description: product.description,
          specifications: product.specifications || {},
          origin_country: product.origin_country || null,
          us_content_pct: product.us_content_pct ?? null
        };
      }
      await client.query(
        `INSERT INTO case_products (id, tenant_id, case_id, product_id, product_snapshot)
         VALUES ($1, $2, $3, $4, $5)`,
        [crypto.randomUUID(), request.auth.tenant_id, caseId, resolvedProductId, JSON.stringify(productSnapshot)]
      );
      productIds.push(resolvedProductId);
    }
    response.locals.result = { status: 201, body: { case_id: caseId, status: 'DRAFT', product_ids: productIds } };
    response.locals.auditEvent = {
      caseId, eventType: 'CASE_CREATED',
      afterState: { state: 'DRAFT', party_count: parties.length, product_count: productIds.length }
    };
    next();
  }), middleware.finalize);

  router.post('/:id/classify', ...chain(CASE_ROLES, 'CLASSIFIER_EXTRACTION'), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT * FROM compliance_cases WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = caseResult.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (!['SCREENING', 'REVIEW_REQUIRED', 'ESCALATED'].includes(caseRecord.state)) {
      throw new ApiError(409, 'VALIDATION_FAILED', { state: caseRecord.state });
    }
    const requestProductId = request.body?.product_id || null;
    const queued = await classifier.enqueue(client, {
      tenantId: request.auth.tenant_id,
      caseId: caseRecord.id,
      requestedBy: request.auth.user_id,
      productId: requestProductId
    });
    const allCached = queued.outcomes.every((outcome) => outcome.cached);
    response.locals.result = {
      status: allCached ? 200 : 202,
      body: {
        case_id: caseRecord.id,
        control_list_version_id: queued.controlListVersion.id,
        cached: allCached,
        classifications: queued.outcomes
      }
    };
    response.locals.auditEvent = {
      caseId: caseRecord.id,
      eventType: 'CLASSIFICATION_REQUESTED',
      afterState: {
        control_list_version_id: queued.controlListVersion.id,
        classifications: queued.outcomes.map((outcome) => ({
          product_id: outcome.product_id,
          job_id: outcome.job_id || null,
          cached: outcome.cached
        }))
      }
    };
    next();
  }), middleware.finalize);

  router.get('/:id/classification', ...chain(CASE_ROLES), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT id FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!caseResult.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const classifications = await classifier.getCaseResults(client, {
      tenantId: request.auth.tenant_id,
      caseId: request.params.id
    });
    response.locals.result = { status: 200, body: { case_id: request.params.id, classifications } };
    response.locals.auditEvent = {
      caseId: request.params.id,
      eventType: 'CLASSIFICATION_VIEWED',
      afterState: { classification_count: classifications.length }
    };
    next();
  }), middleware.finalize);

  router.post('/:id/licence-determination', ...chain(CASE_ROLES, 'LICENCE'), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT id, state FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = caseResult.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (!['SCREENING', 'REVIEW_REQUIRED', 'ESCALATED'].includes(caseRecord.state)) {
      throw new ApiError(409, 'VALIDATION_FAILED', { state: caseRecord.state });
    }
    let determination;
    try {
      determination = await licence.determine(client, {
        tenantId: request.auth.tenant_id,
        caseId: request.params.id
      });
    } catch (error) {
      if (['MODEL_OUTPUT_INVALID', 'MODEL_PROVIDER_FAILED', 'MODEL_PROVIDER_UNAVAILABLE', 'MODEL_TIMEOUT'].includes(error.code)) {
        throw new ApiError(502, error.code);
      }
      throw error;
    }
    response.locals.result = {
      status: 201,
      body: { case_id: request.params.id, licence_determination: determination }
    };
    response.locals.auditEvent = {
      caseId: request.params.id,
      eventType: 'LICENCE_DETERMINATION_REQUESTED',
      afterState: {
        determination_id: determination.determination_id,
        outcome: determination.outcome
      }
    };
    next();
  }), middleware.finalize);

  router.get('/:id/licence-determination', ...chain(CASE_ROLES), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT id FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!caseResult.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const results = await licence.getCaseResults(client, {
      tenantId: request.auth.tenant_id,
      caseId: request.params.id
    });
    response.locals.result = {
      status: 200,
      body: { case_id: request.params.id, ...results }
    };
    response.locals.auditEvent = {
      caseId: request.params.id,
      eventType: 'LICENCE_DETERMINATION_VIEWED',
      afterState: {
        assessment_count: results.assessments.length,
        determination_id: results.determination?.id || null
      }
    };
    next();
  }), middleware.finalize);

  router.post('/:id/confirm-intake', ...chain(INTAKE_ROLES, null, requireIntakeRole), asyncHandler(async (request, response, next) => {
    const body = request.body || {};
    if (body.end_use_confirmed !== true) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['end_use_confirmed'] });
    }
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT * FROM compliance_cases
        WHERE id = $1 AND tenant_id = $2
        FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = caseResult.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (caseRecord.state !== 'DRAFT') throw new ApiError(409, 'VALIDATION_FAILED', { state: caseRecord.state });

    const documentResult = await client.query(
      `SELECT *
         FROM case_documents
        WHERE tenant_id = $1 AND case_id = $2
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        FOR UPDATE`,
      [request.auth.tenant_id, caseRecord.id]
    );
    const document = documentResult.rows[0];
    if (!document) throw new ApiError(409, 'DOCUMENT_REQUIRED');
    const documentFlags = Array.isArray(document.compliance_flags) ? document.compliance_flags : [];
    const requiresComplianceFlagAcknowledgement = documentFlags.some((flag) => ['HIGH', 'CRITICAL'].includes(String(flag.severity || '').toUpperCase()));
    if (requiresComplianceFlagAcknowledgement && body.compliance_flags_reviewed !== true) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['compliance_flags_reviewed'] });
    }

    const confirmed = Array.isArray(body.confirmed_fields)
      ? fieldObject(body.confirmed_fields)
      : (body.confirmed_fields || {});
    const submittedLineItems = Array.isArray(body.line_items) ? body.line_items : [];
    const lineItems = (submittedLineItems.length ? submittedLineItems : (Array.isArray(document.extracted_line_items) ? document.extracted_line_items : []))
      .filter((item) => Number.isInteger(Number.parseInt(item?.line_number, 10)));
    const lineItemValue = (item, key) => {
      const value = item?.[key];
      return String(value && typeof value === 'object' ? value.value || '' : value || '').trim();
    };
    const value = (name, fallback = '', maxLen = 0) => { const v = String(confirmed[name] ?? fallback ?? '').trim(); return maxLen ? v.slice(0, maxLen) : v; };
    const declaredEndUse = value('declared_end_use', value('stated_end_use', caseRecord.declared_end_use || caseRecord.stated_end_use));
    const destinationCountry = value('destination_country', caseRecord.destination_country).toUpperCase();
    const confirmedCaseRef = value('case_ref', caseRecord.case_ref);
    if (!declaredEndUse || !destinationCountry) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['destination_country', 'declared_end_use'] });
    }
    if (!confirmedCaseRef) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['case_ref'] });
    const duplicateCaseRef = await client.query(
      `SELECT 1 FROM compliance_cases
        WHERE tenant_id = $1 AND case_ref = $2 AND id <> $3`,
      [request.auth.tenant_id, confirmedCaseRef, caseRecord.id]
    );
    if (duplicateCaseRef.rows[0]) throw new ApiError(409, 'CASE_REFERENCE_EXISTS');
    const country = await client.query(
      `SELECT 1 FROM countries WHERE code = $1 AND is_active = TRUE`,
      [destinationCountry]
    );
    if (!country.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['destination_country'] });

    const duplicateDocumentResult = document.file_hash
      ? await client.query(
        `SELECT c.case_ref, cd.created_at AS uploaded_at
           FROM case_documents cd
           JOIN compliance_cases c ON c.id = cd.case_id AND c.tenant_id = cd.tenant_id
          WHERE cd.tenant_id = $1 AND cd.file_hash = $2 AND cd.case_id <> $3
          ORDER BY cd.created_at DESC
          LIMIT 1`,
        [request.auth.tenant_id, document.file_hash, caseRecord.id]
      )
      : { rows: [] };
    const duplicateDocument = duplicateDocumentResult.rows[0] || null;
    const invoiceNumber = value('invoice_number', caseRecord.invoice_number);
    const duplicateInvoiceResult = invoiceNumber
      ? await client.query(
        `SELECT case_ref, created_at AS submitted_at
           FROM compliance_cases
          WHERE tenant_id = $1 AND invoice_number = $2 AND id <> $3
          ORDER BY created_at DESC
          LIMIT 1`,
        [request.auth.tenant_id, invoiceNumber, caseRecord.id]
      )
      : { rows: [] };
    const duplicateInvoice = duplicateInvoiceResult.rows[0] || null;
    const tenantResult = await client.query(
      `SELECT COALESCE(company_name, name, '') AS company_name
         FROM tenants WHERE id = $1`,
      [request.auth.tenant_id]
    );
    const tenantCompanyName = tenantResult.rows[0]?.company_name || '';
    const parties = Array.isArray(body.parties) ? body.parties : [];
    const exporter = parties.find((party) => String(party.role || '').toUpperCase() === 'EXPORTER');
    const exporterName = String(exporter?.name || value('exporter_name')).trim();
    const exporterMatch = !exporterName || fuzzyMatch(exporterName, tenantCompanyName);
    const overrides = body.validation_overrides || {};
    if (!exporterMatch && overrides.exporter_mismatch_acknowledged !== true) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['validation_overrides.exporter_mismatch_acknowledged'] });
    }
    if (duplicateDocument && !String(overrides.duplicate_document_reason || '').trim()) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['validation_overrides.duplicate_document_reason'] });
    }
    if (duplicateInvoice && !String(overrides.duplicate_invoice_reason || '').trim()) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['validation_overrides.duplicate_invoice_reason'] });
    }
    if (!parties.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties'] });
    for (const party of parties) {
      if (!PARTY_ROLES.has(String(party.role || '').toUpperCase())) {
        throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties.role'] });
      }
      if (!party.registry_party_id && !String(party.name || '').trim()) {
        throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties.name'] });
      }
    }

    const plannedShipDate = value('ship_date', value('planned_ship_date', caseRecord.planned_ship_date));
    if (plannedShipDate) {
      const date = new Date(`${plannedShipDate}T00:00:00Z`);
      if (Number.isNaN(date.getTime())) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['planned_ship_date'] });
      const days = Math.floor((Date.now() - date.getTime()) / 86400000);
      const futureDays = Math.floor((date.getTime() - Date.now()) / 86400000);
      if ((days > 90 || futureDays > 365) && overrides.ship_date_confirmed !== true) {
        throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['validation_overrides.ship_date_confirmed'] });
      }
    }

    await client.query(
      `UPDATE compliance_cases
          SET case_ref = $3,
              destination_country = $4,
              stated_end_use = $5,
              declared_end_use = $5,
              incoterms = $6,
              planned_ship_date = $7,
              invoice_number = $8,
              product_description = NULLIF($9, ''),
              product_part_number = NULLIF($10, ''),
              quantity = NULLIF($11, '')
        WHERE id = $1 AND tenant_id = $2`,
      [
        caseRecord.id, request.auth.tenant_id, confirmedCaseRef, destinationCountry, declaredEndUse,
        value('incoterms', caseRecord.incoterms, 8), plannedShipDate || null, invoiceNumber || null,
        value('product_description'), value('part_number'), value('quantity')
      ]
    );

    for (const party of parties) {
      const role = String(party.role).toUpperCase();
      let partyId = party.registry_party_id || null;
      if (partyId) {
        const existing = await client.query(
          `SELECT id FROM parties WHERE id = $1 AND tenant_id = $2`,
          [partyId, request.auth.tenant_id]
        );
        if (!existing.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['parties.registry_party_id'] });
      } else {
        partyId = crypto.randomUUID();
        const legalName = String(party.name).trim();
        const arabicName = String(party.arabic_name || '').trim() || null;
        await client.query(
          `INSERT INTO parties (id, tenant_id, legal_name, arabic_name, name_script, country_code)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            partyId, request.auth.tenant_id, legalName, arabicName,
            arabicName && !party.english_name ? 'ARABIC' : 'LATIN',
            party.country_code ? String(party.country_code).toUpperCase() : null
          ]
        );
      }
      await client.query(
        `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (case_id, party_id, party_role) DO NOTHING`,
        [crypto.randomUUID(), request.auth.tenant_id, caseRecord.id, partyId, role]
      );
    }

    const productsToCreate = lineItems.length
      ? lineItems.map((item) => ({
        name: lineItemValue(item, 'description') || lineItemValue(item, 'part_number') || `Line item ${item.line_number}`,
        description: lineItemValue(item, 'description') || lineItemValue(item, 'part_number'),
        part_number: lineItemValue(item, 'part_number'),
        origin_country: lineItemValue(item, 'country_of_origin'),
        specifications: {
          line_number: Number.parseInt(item.line_number, 10),
          quantity: lineItemValue(item, 'quantity'),
          unit: lineItemValue(item, 'unit'),
          unit_price: lineItemValue(item, 'unit_price'),
          line_total: lineItemValue(item, 'line_total'),
          currency: lineItemValue(item, 'currency'),
          hs_code: lineItemValue(item, 'hs_code')
        }
      })).filter((item) => item.description)
      : [{
        name: value('product_name', value('product_description')),
        description: value('product_description', value('product_name')),
        part_number: value('part_number'),
        origin_country: value('country_of_origin'),
        specifications: { quantity: value('quantity') }
      }].filter((item) => item.name && item.description);
    for (const productInput of productsToCreate) {
      const fingerprint = productFingerprint(productInput);
      let product = null;
      if (productInput.part_number) {
        const existing = await client.query(
          `SELECT id, name, description, part_number FROM products WHERE tenant_id = $1 AND part_number = $2 LIMIT 1`,
          [request.auth.tenant_id, productInput.part_number]
        );
        product = existing.rows[0] || null;
      }
      if (!product) {
        const productResult = await client.query(
          `INSERT INTO products (
             id, tenant_id, part_number, name, description, specifications,
             origin_country, product_fingerprint
           ) VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''), $8)
           ON CONFLICT (tenant_id, product_fingerprint) WHERE product_fingerprint IS NOT NULL
           DO UPDATE SET name = products.name
           RETURNING id, name, description, part_number`,
          [
            crypto.randomUUID(), request.auth.tenant_id, productInput.part_number || null,
            productInput.name, productInput.description, JSON.stringify(productInput.specifications || {}),
            toIsoCountryCode(productInput.origin_country), fingerprint
          ]
        );
        product = productResult.rows[0];
      }
      await client.query(
        `INSERT INTO case_products (id, tenant_id, case_id, product_id, product_snapshot)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING`,
        [
          crypto.randomUUID(), request.auth.tenant_id, caseRecord.id, product.id,
           JSON.stringify({ ...productInput.specifications, name: product.name, description: product.description, part_number: product.part_number, origin_country: productInput.origin_country || null })
        ]
      );
    }

    await client.query(
      `UPDATE case_documents
          SET confirmed_by = $4, extraction_reviewed_at = now(),
              extraction_reviewed_by = $4, extraction_status = 'APPLIED'
        WHERE tenant_id = $1 AND case_id = $2 AND id = $3`,
      [request.auth.tenant_id, caseRecord.id, document.id, request.auth.user_id]
    );
    await assertSystemTransition(client, caseRecord, 'SUBMITTED');
    await client.query(
      `UPDATE compliance_cases SET state = 'SUBMITTED' WHERE id = $1 AND tenant_id = $2`,
      [caseRecord.id, request.auth.tenant_id]
    );

    response.locals.result = {
      status: 202,
      body: {
        case_id: caseRecord.id,
        case_ref: caseRecord.case_ref,
        state: 'SUBMITTED',
        status: 'SUBMITTED',
        orchestration: 'QUEUED'
      }
    };
    response.locals.auditEvents = [
      ...(overrides.exporter_mismatch_acknowledged === true ? [{
        caseId: caseRecord.id,
        eventType: 'DOCUMENT_OWNERSHIP_CONFIRMED',
        afterState: { exporter_name: exporterName, tenant_company_name: tenantCompanyName },
        rationale: 'Officer confirmed authority to submit on behalf of the named exporter.'
      }] : []),
      ...(duplicateDocument ? [{
        caseId: caseRecord.id,
        eventType: 'DUPLICATE_DOCUMENT_OVERRIDE',
        afterState: { original_case_ref: duplicateDocument.case_ref },
        rationale: String(overrides.duplicate_document_reason).trim()
      }] : []),
      ...(duplicateInvoice ? [{
        caseId: caseRecord.id,
        eventType: 'DUPLICATE_INVOICE_OVERRIDE',
        afterState: { original_case_ref: duplicateInvoice.case_ref, invoice_number: invoiceNumber },
        rationale: String(overrides.duplicate_invoice_reason).trim()
      }] : []),
      ...(overrides.ship_date_confirmed === true ? [{
        caseId: caseRecord.id,
        eventType: 'SHIP_DATE_CONFIRMED',
        afterState: { planned_ship_date: plannedShipDate }
      }] : []),
      {
        caseId: caseRecord.id,
        eventType: 'END_USE_CONFIRMED',
        afterState: {
          end_use_confirmed: true,
          compliance_flags_reviewed: !requiresComplianceFlagAcknowledgement || body.compliance_flags_reviewed === true,
          line_item_count: productsToCreate.length,
          confirmed_by: request.auth.user_id
        }
      },
      {
        caseId: caseRecord.id,
        eventType: 'CASE_SUBMITTED',
        beforeState: { state: 'DRAFT' },
        afterState: { state: 'SUBMITTED', orchestration: 'QUEUED' }
      }
    ];
    response.locals.afterCommit = () => orchestrator?.(caseRecord.id, request.auth.tenant_id);
    next();
  }), middleware.finalize);

  router.post('/:id/retrigger', ...chain(['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'SUPER_ADMIN']), asyncHandler(async (request, response) => {
    const client = response.locals.dbClient;
    const result = await client.query(
      `SELECT * FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = result.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (!['SUBMITTED', 'SCREENING'].includes(caseRecord.state)) {
      throw new ApiError(409, 'VALIDATION_FAILED', { message: 'Case is not in a retriggerable state', state: caseRecord.state });
    }
    orchestrator?.(caseRecord.id, request.auth.tenant_id);
    return response.status(202).json({ case_id: caseRecord.id, message: 'Pipeline retriggered' });
  }));

  router.post('/:id/submit', ...chain(CASE_ROLES, 'SANCTIONS'), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const result = await client.query(
      `SELECT * FROM compliance_cases WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = result.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (caseRecord.state !== 'DRAFT') throw new ApiError(409, 'VALIDATION_FAILED', { state: caseRecord.state });
    // Pre-flight the mandatory-fields guard so an incomplete case returns a clear
    // list of what is missing instead of an opaque IMMUTABLE_RULE / WORKFLOW_GUARD.
    const completeness = await client.query(
      `SELECT
         (SELECT count(*)::int FROM case_parties  WHERE case_id = $1 AND tenant_id = $2) AS party_count,
         (SELECT count(*)::int FROM case_products WHERE case_id = $1 AND tenant_id = $2) AS product_count`,
      [caseRecord.id, request.auth.tenant_id]
    );
    const endUse = String(caseRecord.stated_end_use || '').trim();
    const missing = [];
    if (!String(caseRecord.destination_country || '').trim()) missing.push('destination country');
    if (!endUse || endUse.toUpperCase() === 'PENDING DOCUMENT REVIEW') missing.push('declared end use');
    if (completeness.rows[0].party_count === 0) missing.push('at least one declared party');
    if (completeness.rows[0].product_count === 0) missing.push('at least one product');
    if (missing.length > 0) {
      throw new ApiError(409, 'CASE_INCOMPLETE', {
        missing,
        hint: 'Complete document review (Case Intake Wizard) or use Amend to add these before submitting.'
      });
    }
    await assertSystemTransition(client, caseRecord, 'SCREENING');
    await client.query(`UPDATE compliance_cases SET state = 'SCREENING' WHERE id = $1`, [caseRecord.id]);
    response.locals.result = {
      status: 202,
      body: { case_id: caseRecord.id, status: 'SCREENING', orchestration: 'QUEUED' }
    };
    response.locals.auditEvent = {
      caseId: caseRecord.id, eventType: 'CASE_SUBMITTED',
      beforeState: { state: 'DRAFT' },
      afterState: { state: 'SCREENING', orchestration: 'QUEUED' }
    };
    response.locals.afterCommit = () => orchestrator?.(caseRecord.id, request.auth.tenant_id);
    next();
  }), middleware.finalize);

  router.get('/:id/progress', ...chain(INTAKE_ROLES, null, requireIntakeRole), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT id, state, ceco_review_required, unified_recommendation, overall_risk
         FROM compliance_cases
        WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = caseResult.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    const auditResult = await client.query(
      `SELECT event_type, occurred_at, after_state
         FROM audit_events
        WHERE tenant_id = $1 AND case_id = $2
          AND (
            event_type LIKE 'ORCHESTRATION_%'
            OR event_type = 'CASE_STATE_CHANGED'
            OR event_type = 'CASE_SUBMITTED_FOR_SCREENING'
          )
        ORDER BY occurred_at ASC, sequence_no ASC`,
      [request.auth.tenant_id, caseRecord.id]
    );
    const events = auditResult.rows;
    const latest = (eventType) => [...events].reverse().find((event) => event.event_type === eventType);
    const screening = latest('ORCHESTRATION_SCREENING_COMPLETED');
    const classificationQueued = latest('ORCHESTRATION_CLASSIFICATION_QUEUED');
    const assessment = latest('ORCHESTRATION_END_USER_END_USE_COMPLETED');
    const risk = latest('ORCHESTRATION_RISK_COMPLETED');
    const licenceEvent = latest('ORCHESTRATION_LICENCE_COMPLETED');
    const completed = latest('ORCHESTRATION_COMPLETED');
    const failed = latest('ORCHESTRATION_FAILED');
    const blocked = caseRecord.state === 'BLOCKED'
      || screening?.after_state?.state === 'BLOCKED'
      || caseRecord.overall_risk === 'BLOCKED';
    const classificationResult = await client.query(
      `SELECT cr.eccn, cr.is_ear99
         FROM classification_results cr
        WHERE cr.tenant_id = $1 AND cr.case_id = $2
        ORDER BY cr.created_at DESC
        LIMIT 1`,
      [request.auth.tenant_id, caseRecord.id]
    );
    const classification = classificationResult.rows[0];
    const step = (name, status, result, event) => ({
      name,
      status,
      result: result || null,
      completed_at: event?.occurred_at || null
    });
    const sanctionsStatus = screening ? (blocked ? 'BLOCKED' : 'COMPLETE')
      : failed ? 'BLOCKED'
        : ['SCREENING'].includes(caseRecord.state) ? 'RUNNING' : 'WAITING';
    const classificationStatus = classification
      ? 'COMPLETE'
      : classificationQueued
        ? (blocked ? 'WAITING' : 'RUNNING')
        : 'WAITING';
    const assessmentStatus = assessment ? 'COMPLETE' : 'WAITING';
    const riskStatus = risk ? 'COMPLETE' : 'WAITING';
    const licenceStatus = licenceEvent ? 'COMPLETE' : 'WAITING';
    const recommendationReady = Boolean(completed || caseRecord.unified_recommendation);
    const steps = [
      step('Sanctions screening', sanctionsStatus, blocked ? 'Hit detected' : screening ? 'Clear' : null, screening),
      step('Product classification', classificationStatus, classification ? `Complete: ${classification.is_ear99 ? 'EAR99' : classification.eccn || 'Pending ECCN'}` : null, classificationStatus === 'COMPLETE' ? classificationQueued : null),
      step('End user assessment', assessmentStatus, assessment ? 'Complete' : null, assessment),
      step('End use assessment', assessmentStatus, assessment ? 'Complete' : null, assessment),
      step('Risk assessment', riskStatus, risk ? `Score: ${risk.after_state?.risk_score ?? 'Complete'}` : null, risk),
      step('Licence determination', licenceStatus, licenceEvent ? 'Complete' : null, licenceEvent),
      step('Recommendation ready', recommendationReady ? 'COMPLETE' : 'WAITING', recommendationReady ? 'Ready for your review' : null, completed)
    ];
    response.locals.result = {
      status: 200,
      body: {
        case_id: caseRecord.id,
        state: caseRecord.state,
        steps,
        recommendation_ready: recommendationReady,
        ceco_review_required: Boolean(caseRecord.ceco_review_required),
        blocked,
        error: failed?.after_state?.error_code || null
      }
    };
    response.locals.auditEvent = {
      caseId: caseRecord.id,
      eventType: 'CASE_PROGRESS_VIEWED',
      afterState: { state: caseRecord.state, recommendation_ready: recommendationReady, blocked }
    };
    next();
  }), middleware.finalize);

  router.get('/:id/ceco-review', ...chain(['COMPLIANCE_ADMIN', 'COMPLIANCE_OFFICER']), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const result = await client.query(
      `SELECT c.id, c.state, c.ceco_review_required, c.ceco_reviewed_by,
              c.ceco_reviewed_at, c.ceco_review_notes,
              u.email AS reviewer_email
         FROM compliance_cases c
         LEFT JOIN users u ON u.id = c.ceco_reviewed_by
        WHERE c.id = $1 AND c.tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    const review = result.rows[0];
    response.locals.result = {
      status: 200,
      body: {
        case_id: review.id,
        state: review.state,
        required: review.ceco_review_required,
        reviewed_by: review.ceco_reviewed_by
          ? { id: review.ceco_reviewed_by, email: review.reviewer_email }
          : null,
        reviewed_at: review.ceco_reviewed_at,
        notes: review.ceco_review_notes
      }
    };
    response.locals.auditEvent = {
      caseId: review.id,
      eventType: 'CECO_REVIEW_VIEWED',
      afterState: { state: review.state, required: review.ceco_review_required }
    };
    next();
  }), middleware.finalize);

  router.patch('/:id/amend', ...chain(['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'SUPER_ADMIN']), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const currentResult = await client.query(
      `SELECT c.*, t.name AS tenant_name
         FROM compliance_cases c
         JOIN tenants t ON t.id = c.tenant_id
        WHERE c.id = $1 AND c.tenant_id = $2
        FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const current = currentResult.rows[0];
    if (!current) throw new ApiError(404, 'NOT_FOUND');
    if (['APPROVED', 'BLOCKED', 'CLOSED'].includes(current.state)) {
      throw new ApiError(409, 'CASE_NOT_AMENDABLE', { state: current.state });
    }
    const reason = String(request.body?.reason || '').trim();
    if (!reason) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['reason'] });
    const allowed = ['destination_country', 'stated_end_use', 'declared_end_use', 'incoterms', 'planned_ship_date', 'product_description', 'product_part_number', 'quantity', 'invoice_number'];
    const changes = {};
    for (const field of allowed) {
      if (Object.prototype.hasOwnProperty.call(request.body || {}, field)) changes[field] = request.body[field] == null ? null : String(request.body[field]).trim();
    }
    if (!Object.keys(changes).length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: allowed });
    const sets = Object.keys(changes).map((field, index) => `${field} = $${index + 3}`).join(', ');
    const values = Object.values(changes);
    const updated = await client.query(
      `UPDATE compliance_cases
          SET ${sets}, state = 'DRAFT', case_version = COALESCE(case_version, 1) + 1,
              overall_risk = NULL, fired_rule_code = NULL, requires_rescreen = FALSE,
              decided_by = NULL, decided_at = NULL, decision_rationale = NULL,
              ceco_reviewed_by = NULL, ceco_reviewed_at = NULL, ceco_review_notes = NULL,
              unified_recommendation = NULL
        WHERE id = $1 AND tenant_id = $2
        RETURNING id, case_ref, state, case_version`,
      [request.params.id, request.auth.tenant_id, ...values]
    );
    await client.query(`DELETE FROM screening_review_decisions WHERE tenant_id = $1 AND case_id = $2`, [request.auth.tenant_id, request.params.id]);
    await client.query(`DELETE FROM screening_results WHERE tenant_id = $1 AND case_id = $2`, [request.auth.tenant_id, request.params.id]);
    await client.query(`DELETE FROM classification_results WHERE tenant_id = $1 AND case_id = $2`, [request.auth.tenant_id, request.params.id]);
    await client.query(`DELETE FROM assessment_results WHERE tenant_id = $1 AND case_id = $2`, [request.auth.tenant_id, request.params.id]);
    await client.query(`DELETE FROM licence_determinations WHERE tenant_id = $1 AND case_id = $2`, [request.auth.tenant_id, request.params.id]);
    await client.query(`DELETE FROM override_records WHERE tenant_id = $1 AND case_id = $2`, [request.auth.tenant_id, request.params.id]);
    await client.query(`DELETE FROM case_amendments WHERE tenant_id = $1 AND case_id = $2 AND next_version = $3`, [request.auth.tenant_id, request.params.id, updated.rows[0].case_version]);
    await client.query(
      `INSERT INTO case_amendments (tenant_id, case_id, previous_version, next_version, reason, changed_fields, created_by)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [request.auth.tenant_id, request.params.id, current.case_version || 1, updated.rows[0].case_version, reason, JSON.stringify(changes), request.auth.user_id]
    );
    response.locals.result = { status: 200, body: { case: updated.rows[0], amended: true } };
    response.locals.auditEvent = { caseId: request.params.id, eventType: 'CASE_AMENDED', beforeState: { state: current.state, case_version: current.case_version || 1 }, afterState: { ...updated.rows[0], reason, changed_fields: changes } };
    next();
  }), middleware.finalize);

  router.post('/:id/parties', ...chain(['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'SUPER_ADMIN']), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const { party_id, party_role } = request.body || {};
    if (!party_id || !party_role) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['party_id', 'party_role'] });
    const caseResult = await client.query(
      `SELECT id, state FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!caseResult.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    if (!['DRAFT'].includes(caseResult.rows[0].state)) throw new ApiError(409, 'CASE_NOT_AMENDABLE', { state: caseResult.rows[0].state });
    const partyResult = await client.query(
      `SELECT id FROM parties WHERE id = $1 AND tenant_id = $2`,
      [party_id, request.auth.tenant_id]
    );
    if (!partyResult.rows[0]) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['party_id'] });
    await client.query(
      `DELETE FROM case_parties WHERE tenant_id = $1 AND case_id = $2 AND party_id = $3`,
      [request.auth.tenant_id, request.params.id, party_id]
    );
    await client.query(
      `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [request.auth.tenant_id, request.params.id, party_id, party_role]
    );
    response.locals.result = { status: 200, body: { case_id: request.params.id, party_id, party_role, added: true } };
    response.locals.auditEvent = { caseId: request.params.id, eventType: 'CASE_PARTY_ADDED', afterState: { party_id, party_role } };
    next();
  }), middleware.finalize);

  router.post('/:id/clone', ...chain(['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'SUPER_ADMIN']), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const sourceResult = await client.query(
      `SELECT c.*, t.name AS tenant_name
         FROM compliance_cases c JOIN tenants t ON t.id = c.tenant_id
        WHERE c.id = $1 AND c.tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    const source = sourceResult.rows[0];
    if (!source) throw new ApiError(404, 'NOT_FOUND');
    const id = crypto.randomUUID();
    const caseRef = await nextCaseReference(client, request.auth.tenant_id, source.tenant_name);
    const retentionUntil = source.retention_until || new Date().toISOString().slice(0, 10);
    const clone = await client.query(
      `INSERT INTO compliance_cases (
         id, tenant_id, case_ref, state, destination_country, stated_end_use, incoterms,
         planned_ship_date, retention_until, product_description, product_part_number,
         quantity, declared_end_use, invoice_number, cloned_from_case_id
       ) VALUES ($1,$2,$3,'DRAFT',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id, case_ref, state, cloned_from_case_id`,
      [id, request.auth.tenant_id, caseRef, source.destination_country, source.stated_end_use, source.incoterms, source.planned_ship_date, retentionUntil, source.product_description, source.product_part_number, source.quantity, source.declared_end_use, source.invoice_number, source.id]
    );
    await client.query(
      `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
       SELECT gen_random_uuid(), tenant_id, $3, party_id, party_role
         FROM case_parties WHERE tenant_id = $1 AND case_id = $2`,
      [request.auth.tenant_id, source.id, id]
    );
    await client.query(
      `INSERT INTO case_products (id, tenant_id, case_id, product_id, product_snapshot)
       SELECT gen_random_uuid(), tenant_id, $3, product_id, product_snapshot
         FROM case_products WHERE tenant_id = $1 AND case_id = $2`,
      [request.auth.tenant_id, source.id, id]
    );
    await client.query(
      `INSERT INTO case_documents (
         id, tenant_id, case_id, document_type, storage_key, original_filename, mime_type,
         size_bytes, content, file_hash, extraction_status, uploaded_by
       )
       SELECT gen_random_uuid(), tenant_id, $3, document_type, storage_key, original_filename,
              mime_type, size_bytes, content, file_hash, extraction_status, uploaded_by
         FROM case_documents WHERE tenant_id = $1 AND case_id = $2`,
      [request.auth.tenant_id, source.id, id]
    );
    response.locals.result = { status: 201, body: { case: clone.rows[0] } };
    response.locals.auditEvent = { caseId: id, eventType: 'CASE_CLONED', afterState: { source_case_id: source.id, case_ref: caseRef } };
    next();
  }), middleware.finalize);

  router.get('/:id/dossier', ...[
    middleware.authenticate,
    middleware.resolveTenant,
    middleware.openTransaction,
    middleware.entitlement,
    middleware.requireRoles(['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'COMPLIANCE_VIEWER'])
  ], asyncHandler(async (request, response) => {
    try {
      const dossier = await loadCaseDossier(response.locals.dbClient, {
        tenantId: request.auth.tenant_id,
        caseId: request.params.id
      });
      if (!dossier) throw new ApiError(404, 'NOT_FOUND');
       dossier.evaluation = await getCaseEvaluation(response.locals.dbClient, request.auth.tenant_id, dossier.case);
      const pdf = await renderCaseDossierPdf({
        dossier,
        generatedBy: request.auth.display_name || request.auth.email
      });
      const storagePath = `dossiers/${request.auth.tenant_id}/${request.params.id}.pdf`;
      await response.locals.dbClient.query(
        `UPDATE compliance_cases SET dossier_pdf_path = $3 WHERE id = $1 AND tenant_id = $2`,
        [request.params.id, request.auth.tenant_id, storagePath]
      );
      await writeAudit(response.locals.dbClient, {
        tenantId: request.auth.tenant_id,
        caseId: request.params.id,
        eventType: 'CASE_DOSSIER_VIEWED',
        actorType: 'USER',
        actorId: request.auth.user_id,
        afterState: { dossier_path: storagePath }
      });
      await response.locals.dbClient.query('COMMIT');
      response.locals.dbClient.release();
      response.locals.dbClient = null;
      response.setHeader('Content-Type', 'application/pdf');
      response.setHeader('Content-Disposition', `attachment; filename="dossier-${dossier.case.case_ref}.pdf"`);
      response.setHeader('Content-Length', pdf.length);
      return response.send(pdf);
    } catch (error) {
      await abortBinary(response);
      throw error;
    }
  }));

  router.post('/:id/ceco-review', ...chain(['COMPLIANCE_ADMIN']), asyncHandler(async (request, response, next) => {
    const confirmed = request.body?.confirm === true || request.body?.confirmed === true;
    const reviewerName = String(request.body?.reviewer_name || '').trim();
    const notes = String(request.body?.notes || '').trim();
    if (!confirmed) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['confirm'] });
    if (!reviewerName) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['reviewer_name'] });

    const client = response.locals.dbClient;
    const result = await client.query(
      `SELECT *
         FROM compliance_cases
        WHERE id = $1 AND tenant_id = $2
        FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = result.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (caseRecord.state !== 'AWAITING_CECO_REVIEW' || !caseRecord.ceco_review_required) {
      throw new ApiError(409, 'VALIDATION_FAILED', { state: caseRecord.state, required: caseRecord.ceco_review_required });
    }

    const expectedName = String(request.auth.display_name || request.auth.email || '').trim();
    if (!expectedName || reviewerName.toLocaleLowerCase() !== expectedName.toLocaleLowerCase()) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['reviewer_name'] });
    }
    const transition = await findTransition(client, caseRecord.state, 'PENDING_DECISION');
    if (!transition || transition.required_role !== request.auth.role) {
      throw new ApiError(409, 'WORKFLOW_TRANSITION');
    }
    await client.query(
      `UPDATE compliance_cases
          SET state = 'PENDING_DECISION',
              ceco_reviewed_by = $3,
              ceco_reviewed_at = now(),
              ceco_review_notes = $4
        WHERE id = $1 AND tenant_id = $2`,
      [caseRecord.id, request.auth.tenant_id, request.auth.user_id, notes]
    );
    response.locals.result = {
      status: 200,
      body: { case_id: caseRecord.id, status: 'PENDING_DECISION' }
    };
    response.locals.auditEvent = {
      caseId: caseRecord.id,
      eventType: 'CECO_REVIEW_COMPLETED',
      beforeState: { state: caseRecord.state },
      afterState: {
        state: 'PENDING_DECISION',
        reviewed_by: request.auth.user_id,
        confirmed
      },
      rationale: notes
    };
    next();
  }), middleware.finalize);

  router.get('/export', ...registryChain, asyncHandler(async (request, response) => {
    try {
      if (request.auth.role !== 'COMPLIANCE_ADMIN') throw new ApiError(403, 'PERMISSION_DENIED');
      const registry = await registryRows(response.locals.dbClient, request, { paged: false });
      if (String(request.query.format || '').toLowerCase() === 'pdf') {
        const analytics = await getRegisterAnalytics(response.locals.dbClient, request.auth.tenant_id, {
          periodStart: request.query.period_start,
          periodEnd: request.query.period_end
        });
        const tenant = await response.locals.dbClient.query('SELECT COALESCE(company_name, name) AS name FROM tenants WHERE id = $1', [request.auth.tenant_id]);
        const pdf = await renderCaseRegisterPdf({
          registry,
          analytics,
          tenantName: tenant.rows[0]?.name,
          periodStart: request.query.period_start,
          periodEnd: request.query.period_end,
          generatedBy: request.auth.display_name || request.auth.email
        });
        await writeAudit(response.locals.dbClient, {
          tenantId: request.auth.tenant_id,
          eventType: 'CASE_REGISTRY_EXPORTED',
          actorType: 'USER',
          actorId: request.auth.user_id,
          afterState: { total_count: registry.total_count, format: 'pdf' }
        });
        await response.locals.dbClient.query('COMMIT');
        response.locals.dbClient.release();
        response.locals.dbClient = null;
        response.type('application/pdf').attachment('case-registry.pdf').send(pdf);
        return;
      }
      const headers = ['case_ref', 'status', 'destination_country', 'party_count', 'product', 'eccn', 'risk', 'created_at', 'decided_at', 'cycle_time_days'];
      const lines = [headers.join(',')];
      for (const item of registry.cases) {
        lines.push(headers.map((header) => `"${String(
          header === 'status' ? item.state
            : header === 'risk' ? item.overall_risk
              : item[header] ?? ''
        ).replaceAll('"', '""')}"`).join(','));
      }
      await writeAudit(response.locals.dbClient, {
        tenantId: request.auth.tenant_id,
        eventType: 'CASE_REGISTRY_EXPORTED',
        actorType: 'USER',
        actorId: request.auth.user_id,
        afterState: { total_count: registry.total_count, format: 'csv' }
      });
      await response.locals.dbClient.query('COMMIT');
      response.locals.dbClient.release();
      response.locals.dbClient = null;
      response.type('text/csv').attachment('case-registry.csv').send(`${lines.join('\n')}\n`);
    } catch (error) {
      await abortBinary(response);
      throw error;
    }
  }));

  router.get('/register/analytics', ...chain(CASE_READ_ROLES), asyncHandler(async (request, response, next) => {
    const analytics = await getRegisterAnalytics(response.locals.dbClient, request.auth.tenant_id, {
      periodStart: request.query.period_start,
      periodEnd: request.query.period_end
    });
    response.locals.result = { status: 200, body: analytics };
    response.locals.auditEvent = {
      eventType: 'CASE_REGISTRY_ANALYTICS_VIEWED',
      afterState: { period_start: request.query.period_start || null, period_end: request.query.period_end || null }
    };
    next();
  }), middleware.finalize);

  router.get('/stats', ...chain(CASE_READ_ROLES), asyncHandler(async (request, response) => {
    const client = response.locals.dbClient;
    const tenantId = request.auth.tenant_id;

    const volumeResult = await client.query(
      `SELECT count(*)::int                                                                        AS total_cases,
              count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int               AS cases_last_30d,
              round(count(*) FILTER (WHERE created_at >= now() - interval '30 days')::numeric / 30, 2)
                                                                                                   AS cases_per_day
         FROM compliance_cases
        WHERE tenant_id = $1`,
      [tenantId]
    );
    const classificationResult = await client.query(
      `SELECT round(
                100.0 * count(DISTINCT c.id) FILTER (WHERE cr.case_id IS NOT NULL)
                / NULLIF(count(DISTINCT c.id), 0),
                1
              ) AS classification_rate,
              count(DISTINCT cr.case_id)::int AS classified_cases
         FROM compliance_cases c
         LEFT JOIN classification_results cr ON cr.case_id = c.id AND cr.tenant_id = c.tenant_id
        WHERE c.tenant_id = $1
          AND c.created_at >= now() - interval '90 days'`,
      [tenantId]
    );
    const stateResult = await client.query(
      `SELECT state, count(*)::int AS count
         FROM compliance_cases
        WHERE tenant_id = $1
        GROUP BY state
        ORDER BY count DESC`,
      [tenantId]
    );

    // Agent latency: derive from classification_agent_runs if available
    let agentLatency = null;
    try {
      const latencyResult = await client.query(
        `SELECT round(avg(extract(epoch FROM (updated_at - created_at)) * 1000)::numeric, 0) AS avg_ms,
                round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM (updated_at - created_at)) * 1000)::numeric, 0) AS p95_ms
           FROM classification_agent_runs
          WHERE tenant_id = $1
            AND status = 'COMPLETE'
            AND created_at >= now() - interval '30 days'`,
        [tenantId]
      );
      agentLatency = latencyResult.rows[0] || null;
    } catch (_) { /* table may not exist in all environments */ }

    response.json({
      volume:             volumeResult.rows[0],
      classification:     classificationResult.rows[0],
      state_distribution: stateResult.rows,
      agent_latency:      agentLatency,
    });
  }));

  router.get('/:id', ...chain(CASE_READ_ROLES), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    const caseResult = await client.query(
      `SELECT * FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = caseResult.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    const screenings = await client.query(
      `SELECT sr.*, lv.fetched_at AS list_sync_date,
              srd.decision AS review_decision, srd.rationale AS review_rationale,
              srd.decided_at AS review_decided_at
         FROM screening_results sr
         JOIN list_versions lv ON lv.id = sr.list_version_id
         LEFT JOIN LATERAL (
           SELECT decision, rationale, decided_at
             FROM screening_review_decisions d
            WHERE d.case_id = sr.case_id AND d.party_id = sr.party_id
              AND d.source_code = sr.source_code
            ORDER BY d.decided_at DESC
            LIMIT 1
         ) srd ON TRUE
        WHERE sr.case_id = $1 AND sr.tenant_id = $2
        ORDER BY sr.screened_at, sr.id`,
      [caseRecord.id, request.auth.tenant_id]
    );
    const classifications = await classifier.getCaseResults(client, {
      tenantId: request.auth.tenant_id,
      caseId: caseRecord.id
    });
    const licenceResults = await licence.getCaseResults(client, {
      tenantId: request.auth.tenant_id,
      caseId: caseRecord.id
    });
    const documents = await client.query(
      `SELECT id, document_type, original_filename, detected_document_type,
              detected_languages, extracted_line_items, compliance_flags,
              extraction_status, created_at
         FROM case_documents
        WHERE case_id = $1 AND tenant_id = $2
        ORDER BY created_at DESC, id DESC`,
      [caseRecord.id, request.auth.tenant_id]
    );
    const evaluation = await getCaseEvaluation(client, request.auth.tenant_id, caseRecord);
    const redFlag = await client.query(
      `SELECT id, flags_identified, flag_count, investigation_notes,
              investigation_completed, bafa_notification_required,
              assessed_by, assessed_at
         FROM case_red_flag_assessments
        WHERE case_id = $1 AND tenant_id = $2`,
      [caseRecord.id, request.auth.tenant_id]
    );
    response.locals.result = {
      status: 200,
      body: {
        case: caseRecord,
        screening_results: screenings.rows,
        classifications,
        licence: licenceResults,
        documents: documents.rows,
        evaluation,
        red_flag_assessment: redFlag.rows[0] || null,
        stale_warning: false
      }
    };
    response.locals.auditEvent = { caseId: caseRecord.id, eventType: 'CASE_VIEWED', afterState: { case_id: caseRecord.id } };
    next();
  }), middleware.finalize);

  router.get('/', ...chain(CASE_READ_ROLES), asyncHandler(async (request, response, next) => {
    const client = response.locals.dbClient;
    if (request.query.registry === 'true') {
      const registry = await registryRows(client, request);
      response.locals.result = { status: 200, body: registry };
      response.locals.auditEvent = { eventType: 'CASE_REGISTRY_VIEWED', afterState: { filters: request.query, total_count: registry.total_count } };
      return next();
    }
    const page = Math.max(1, Number.parseInt(request.query.page || '1', 10));
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(request.query.page_size || '25', 10)));
    const clauses = ['tenant_id = $1'];
    const params = [request.auth.tenant_id];
    // Archived cases are hidden from the list unless explicitly requested.
    if (String(request.query.include_archived) !== 'true') {
      clauses.push('archived_at IS NULL');
    }
    for (const [column, operator, value] of [
      ['state', '=', request.query.status],
      ['created_at', '>=', request.query.date_from],
      ['created_at', '<', request.query.date_to],
      ['decided_by', '=', request.query.assigned_to]
    ]) {
      if (!value) continue;
      params.push(value);
      clauses.push(`${column} ${operator} $${params.length}`);
    }
    const where = `WHERE ${clauses.join(' AND ')}`;
    params.push(pageSize, (page - 1) * pageSize);
    const result = await client.query(
      `SELECT id, case_ref, state, destination_country, overall_risk, requires_rescreen, created_at
         FROM compliance_cases
         ${where}
        ORDER BY created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    response.locals.result = { status: 200, body: { page, page_size: pageSize, cases: result.rows } };
    response.locals.auditEvent = { eventType: 'CASE_LIST_VIEWED', afterState: { filters: request.query } };
    next();
  }), middleware.finalize);

  router.post('/:id/sanctions-review', ...chain(['COMPLIANCE_OFFICER']), asyncHandler(async (request, response, next) => {
    const decision = String(request.body?.decision || '').toUpperCase();
    const rationale = String(request.body?.rationale || '').trim();
    if (!['FALSE_POSITIVE_CONFIRMED', 'SANCTIONS_HIT_CONFIRMED'].includes(decision)) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['decision'] });
    }
    if (!rationale) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['rationale'] });

    const client = response.locals.dbClient;
    const allHits = await client.query(
      `SELECT sr.id, sr.party_id, sr.matched_entry_id, sr.source_code, sr.top_score
         FROM screening_results sr
        WHERE sr.case_id = $1 AND sr.tenant_id = $2 AND sr.status = 'POTENTIAL_HIT'
        ORDER BY sr.top_score DESC, sr.screened_at DESC`,
      [request.params.id, request.auth.tenant_id]
    );
    if (!allHits.rows.length) throw new ApiError(409, 'VALIDATION_FAILED', { state: 'NO_POTENTIAL_HIT' });

    const caseResult = await client.query(
      `SELECT * FROM compliance_cases WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = caseResult.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');
    if (caseRecord.state !== 'SCREENING_REVIEW') {
      throw new ApiError(409, 'VALIDATION_FAILED', { state: caseRecord.state });
    }

    const transition = await findTransition(
      client,
      caseRecord.state,
      decision === 'FALSE_POSITIVE_CONFIRMED' ? 'SCREENING' : 'BLOCKED'
    );
    if (!transition
      || transition.required_role !== request.auth.role
      || !(await guardPasses(client, transition, caseRecord, {
        falsePositiveConfirmed: decision === 'FALSE_POSITIVE_CONFIRMED',
        rationale
      }))) {
      throw new ApiError(409, 'WORKFLOW_TRANSITION');
    }

    // Record decisions for all potential hits in one pass
    for (const screeningResult of allHits.rows) {
      await client.query(
        `INSERT INTO screening_review_decisions (
           id, tenant_id, case_id, party_id, screening_result_id,
           matched_entry_id, source_code, decision, rationale, decided_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (case_id, party_id, matched_entry_id, source_code)
         DO UPDATE SET decision = EXCLUDED.decision,
                       rationale = EXCLUDED.rationale,
                       decided_by = EXCLUDED.decided_by,
                       decided_at = now()`,
        [
          crypto.randomUUID(), request.auth.tenant_id, caseRecord.id, screeningResult.party_id,
          screeningResult.id, screeningResult.matched_entry_id, screeningResult.source_code,
          decision, rationale, request.auth.user_id
        ]
      );
    }

    if (decision === 'FALSE_POSITIVE_CONFIRMED') {
      await client.query(
        `UPDATE compliance_cases
            SET state = 'SCREENING', fired_rule_code = NULL
          WHERE id = $1 AND tenant_id = $2`,
        [caseRecord.id, request.auth.tenant_id]
      );
      response.locals.result = {
        status: 202,
        body: { case_id: caseRecord.id, status: 'SCREENING', orchestration: 'QUEUED', hits_cleared: allHits.rows.length }
      };
      response.locals.auditEvent = {
        caseId: caseRecord.id,
        eventType: 'FALSE_POSITIVE_CONFIRMED',
        beforeState: { state: caseRecord.state, hits_count: allHits.rows.length },
        afterState: { state: 'SCREENING', hits_cleared: allHits.rows.length },
        rationale
      };
      response.locals.afterCommit = () => orchestrator?.(caseRecord.id, request.auth.tenant_id);
    } else {
      await client.query(
        `UPDATE compliance_cases
            SET state = 'BLOCKED', overall_risk = 'BLOCKED', fired_rule_code = 'RULE_1',
                decided_by = $3, decided_at = now(), decision_rationale = $4
          WHERE id = $1 AND tenant_id = $2`,
        [caseRecord.id, request.auth.tenant_id, request.auth.user_id, rationale]
      );
      response.locals.result = {
        status: 200,
        body: { case_id: caseRecord.id, status: 'BLOCKED' }
      };
      response.locals.auditEvent = {
        caseId: caseRecord.id,
        eventType: 'SANCTIONS_HIT_CONFIRMED',
        beforeState: { state: caseRecord.state, hits_count: allHits.rows.length },
        afterState: { state: 'BLOCKED', hits_confirmed: allHits.rows.length },
        rationale
      };
    }
    next();
  }), middleware.finalize);

  // ── Red flag assessment ──────────────────────────────────────────────────────
  router.post('/:id/red-flag-assessment', ...chain(['COMPLIANCE_ADMIN', 'COMPLIANCE_OFFICER']), asyncHandler(async (request, response) => {
    const caseId = String(request.params.id || '');
    const body = request.body || {};
    const flags = Array.isArray(body.flags_identified) ? body.flags_identified : [];
    const flagCount = flags.length;
    const needsNotification = flags.some(f => f.requires_notification === true);
    const client = response.locals.dbClient;

    const existing = await client.query(
      `SELECT id FROM case_red_flag_assessments WHERE case_id = $1 AND tenant_id = $2`,
      [caseId, request.auth.tenant_id]
    );

    let result;
    if (existing.rows[0]) {
      result = await client.query(
        `UPDATE case_red_flag_assessments
            SET flags_identified = $3::jsonb, flag_count = $4,
                investigation_notes = $5, investigation_completed = $6,
                bafa_notification_required = $7, bafa_notification_notes = $8,
                assessed_by = $9, assessed_at = now(), updated_at = now()
          WHERE case_id = $1 AND tenant_id = $2
          RETURNING *`,
        [caseId, request.auth.tenant_id, JSON.stringify(flags), flagCount,
         body.investigation_notes || null, body.investigation_completed === true,
         needsNotification || body.bafa_notification_required === true,
         body.bafa_notification_notes || null, request.auth.user_id]
      );
    } else {
      result = await client.query(
        `INSERT INTO case_red_flag_assessments
           (case_id, tenant_id, assessed_by, flags_identified, flag_count,
            investigation_notes, investigation_completed,
            bafa_notification_required, bafa_notification_notes)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9)
         RETURNING *`,
        [caseId, request.auth.tenant_id, request.auth.user_id,
         JSON.stringify(flags), flagCount,
         body.investigation_notes || null, body.investigation_completed === true,
         needsNotification || body.bafa_notification_required === true,
         body.bafa_notification_notes || null]
      );
    }
    response.locals.result = { status: 200, body: { assessment: result.rows[0] } };
    response.locals.auditEvent = {
      caseId, eventType: 'CASE_RED_FLAG_ASSESSED',
      afterState: { flag_count: flagCount, notification_required: needsNotification }
    };
    response.locals.dbClient.query('COMMIT').catch(() => {});
    return response.status(200).json({ assessment: result.rows[0], request_id: response.locals.requestId });
  }));

  // ── Catch-all assessment ─────────────────────────────────────────────────────
  router.post('/:id/catch-all-assessment', ...chain(['COMPLIANCE_ADMIN', 'COMPLIANCE_OFFICER']), asyncHandler(async (request, response) => {
    const caseId = String(request.params.id || '');
    const body = request.body || {};
    const assessment = {
      triggered: body.triggered === true,
      q1_military_use: body.q1_military_use || null,
      q2_wmd_connection: body.q2_wmd_connection || null,
      q3_embargo_country: body.q3_embargo_country || null,
      notes: body.notes || null,
      assessed_by: request.auth.user_id,
      assessed_at: new Date().toISOString()
    };
    const result = await response.locals.dbClient.query(
      `UPDATE compliance_cases
          SET catch_all_assessment = $2::jsonb
        WHERE id = $1 AND tenant_id = $3
        RETURNING id, catch_all_assessment`,
      [caseId, JSON.stringify(assessment), request.auth.tenant_id]
    );
    if (!result.rows[0]) throw new ApiError(404, 'NOT_FOUND');
    response.locals.dbClient.query('COMMIT').catch(() => {});
    return response.status(200).json({ case: result.rows[0], request_id: response.locals.requestId });
  }));

  router.post('/:id/decision', ...chain(['COMPLIANCE_OFFICER']), asyncHandler(async (request, response, next) => {
    const decision = String(request.body?.decision || '').toUpperCase();
    const rationale = String(request.body?.rationale || '').trim();
    if (!['APPROVE', 'BLOCK'].includes(decision)) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['decision'] });
    if (!rationale) throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['rationale'] });
    const client = response.locals.dbClient;
    const result = await client.query(
      `SELECT * FROM compliance_cases WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [request.params.id, request.auth.tenant_id]
    );
    const caseRecord = result.rows[0];
    if (!caseRecord) throw new ApiError(404, 'NOT_FOUND');

    let rejection = null;
    if (decision === 'APPROVE') {
      const confirmed = await client.query(
        `SELECT EXISTS (
           SELECT 1
             FROM screening_results sr
             JOIN list_sources ls ON ls.code = sr.source_code
            WHERE sr.case_id = $1 AND sr.tenant_id = $2
              AND sr.status = 'CONFIRMED_HIT' AND ls.is_blocking = TRUE
         ) AS exists`,
        [caseRecord.id, request.auth.tenant_id]
      );
      if (confirmed.rows[0].exists) rejection = 'RULE_1';
      else if (await hasComprehensiveEmbargo(client, caseRecord.destination_country)
        && !(await hasLicenceRecord(client, caseRecord.id))) rejection = 'RULE_2';
      else {
        const screening = await client.query(
          `SELECT 1 FROM screening_results WHERE case_id = $1 AND tenant_id = $2 LIMIT 1`,
          [caseRecord.id, request.auth.tenant_id]
        );
        if (!screening.rows[0]) rejection = 'RULE_3';
        else {
          const classification = await client.query(
            `SELECT
               EXISTS (
                 SELECT 1 FROM case_products
                  WHERE case_id = $1 AND tenant_id = $2
               )
               AND NOT EXISTS (
                 SELECT 1
                   FROM case_products cp
                  WHERE cp.case_id = $1
                    AND cp.tenant_id = $2
                    AND NOT EXISTS (
                      SELECT 1
                        FROM classification_results cr
                       WHERE cr.case_id = cp.case_id
                         AND cr.product_id = cp.product_id
                         AND cr.tenant_id = cp.tenant_id
                         AND cr.status IN ('CLASSIFIED', 'EAR99')
                         AND cr.requires_revalidation = FALSE
                         AND cr.requires_human_review = FALSE
                    )
               ) AS complete`,
            [caseRecord.id, request.auth.tenant_id]
          );
          if (!classification.rows[0].complete) rejection = 'CLASSIFICATION_REQUIRED';
        }
      }
    }
    const newState = decision === 'APPROVE' ? 'APPROVED' : 'BLOCKED';
    const transition = await findTransition(client, caseRecord.state, newState);
    if (!rejection) {
      if (!transition || transition.required_role !== request.auth.role
        || (transition.requires_rationale && !rationale)) {
        rejection = 'WORKFLOW_TRANSITION';
      } else if (!(await guardPasses(client, transition, caseRecord, {
        rationale,
        planPermitsAutoClear: false
      }))) {
        rejection = 'WORKFLOW_GUARD';
      }
    }

    if (rejection) {
      if (rejection === 'RULE_1' || rejection === 'RULE_2') {
        await client.query(
          `UPDATE compliance_cases SET state = 'BLOCKED', overall_risk = 'BLOCKED', fired_rule_code = $2 WHERE id = $1`,
          [caseRecord.id, rejection]
        );
      }
      response.locals.result = {
        status: 409,
        body: { error: { code: 'IMMUTABLE_RULE', rule: rejection } }
      };
      response.locals.auditEvent = {
        caseId: caseRecord.id, eventType: 'DECISION_REJECTED',
        beforeState: { state: caseRecord.state },
        afterState: { state: rejection === 'RULE_1' || rejection === 'RULE_2' ? 'BLOCKED' : caseRecord.state },
        rationale
      };
      return next();
    }

    await client.query(
      `UPDATE compliance_cases
          SET state = $2::varchar, decided_by = $3, decided_at = now(), decision_rationale = $4,
              overall_risk = CASE WHEN $2::varchar = 'BLOCKED' THEN 'BLOCKED' ELSE overall_risk END
        WHERE id = $1`,
      [caseRecord.id, newState, request.auth.user_id, rationale]
    );
    response.locals.result = { status: 200, body: { case_id: caseRecord.id, status: newState } };
    response.locals.auditEvent = {
      caseId: caseRecord.id, eventType: 'CASE_DECIDED',
      beforeState: { state: caseRecord.state }, afterState: { state: newState }, rationale
    };
    next();
  }), middleware.finalize);

  return router;
}

module.exports = { caseRouter };