'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { ApiError, asyncHandler } = require('./errors');
const { writeAudit } = require('./audit');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDENTIFIER_PATTERN = /^[a-z_][a-z0-9_]*$/;

const TABLES = {
  sanctions_entries: {
    table: 'sanctions_entries',
    label: 'Sanctions & List Entries',
    columns: ['id', 'source_code', 'source_ref', 'entity_type', 'programs', 'country_code', 'remarks', 'first_seen_version', 'last_seen_version', 'is_current'],
    displayColumns: ['id', 'name', 'country_code', 'source_code', 'source_ref', 'entity_type', 'remarks', 'is_current'],
    search: ['source_ref', 'country_code', 'remarks'],
    extraSearch: ['raw_name', 'normalised_name'],
    extraSelect: '(SELECT string_agg(raw_name, \', \' ORDER BY id) FROM sanctions_entry_names WHERE entry_id = se."id") AS name',
    filters: ['source_code', 'country_code'],
    editable: ['source_code', 'source_ref', 'entity_type', 'programs', 'country_code', 'remarks', 'is_current'],
    create: ['source_code', 'source_ref', 'entity_type', 'programs', 'country_code', 'remarks', 'is_current'],
    delete: true,
    deleteConfirmation: 'DELETE_ENTRY'
  },
  screening_results: {
    table: 'screening_results',
    label: 'Screening Results',
    columns: ['id', 'tenant_id', 'case_id', 'party_id', 'source_code', 'list_version_id', 'status', 'top_score', 'matched_entry_id', 'triggering_variant', 'screened_at'],
    search: ['source_code', 'status', 'triggering_variant'],
    filters: ['source_code', 'status'],
    immutable: true
  },
  compliance_cases: {
    table: 'compliance_cases',
    label: 'Compliance Cases',
    columns: ['id', 'tenant_id', 'case_ref', 'state', 'destination_country', 'overall_risk', 'fired_rule_code', 'created_at', 'decided_at', 'ceco_review_required', 'ceco_review_notes', 'unified_recommendation', 'product_description', 'invoice_number'],
    search: ['case_ref', 'state', 'destination_country', 'product_description', 'invoice_number'],
    filters: ['state', 'tenant_id', 'destination_country'],
    editable: ['state', 'decision_rationale', 'ceco_review_required', 'ceco_reviewed_by', 'ceco_reviewed_at', 'ceco_review_notes', 'unified_recommendation'],
    delete: true,
    deleteConfirmation: 'CASE_REF'
  },
  case_line_items: {
    table: 'case_products',
    label: 'Case Line Items',
    columns: ['id', 'tenant_id', 'case_id', 'product_id', 'product_snapshot', 'created_at'],
    search: ['case_id', 'product_id'],
    filters: ['tenant_id'],
    immutable: true
  },
  parties: {
    table: 'parties',
    label: 'Parties',
    columns: ['id', 'tenant_id', 'legal_name', 'arabic_name', 'country_code', 'registration_no', 'address'],
    search: ['legal_name', 'arabic_name', 'country_code', 'registration_no', 'address'],
    filters: ['country_code'],
    editable: ['legal_name', 'arabic_name', 'name_script', 'original_script_name', 'country_code', 'address', 'address_type', 'registration_no', 'incorporated_on', 'website'],
    create: ['tenant_id', 'legal_name', 'arabic_name', 'name_script', 'original_script_name', 'country_code', 'address', 'address_type', 'registration_no', 'incorporated_on', 'website'],
    delete: true,
    deleteConfirmation: 'DELETE_RECORD'
  },
  documents: {
    table: 'case_documents',
    label: 'Documents',
    columns: ['id', 'tenant_id', 'case_id', 'document_type', 'original_filename', 'detected_document_type', 'extraction_status', 'mime_type', 'size_bytes', 'created_at', 'extraction_reviewed_at'],
    search: ['original_filename', 'document_type', 'detected_document_type', 'extraction_status'],
    filters: ['document_type', 'extraction_status'],
    immutable: true
  },
  tenants: {
    table: 'tenants',
    label: 'Tenants',
    columns: ['id', 'name', 'status', 'company_name', 'country_of_incorporation', 'registration_number', 'primary_compliance_email', 'created_at', 'updated_at'],
    search: ['name', 'company_name', 'registration_number', 'primary_compliance_email'],
    filters: ['status', 'country_of_incorporation'],
    editable: ['name', 'status', 'company_name', 'country_of_incorporation', 'registration_number', 'primary_compliance_email'],
    delete: false
  },
  users: {
    table: 'users',
    label: 'Users & Access',
    columns: ['id', 'tenant_id', 'email', 'display_name', 'full_name', 'job_title', 'role', 'status', 'created_at', 'updated_at', 'access_revoked_at'],
    search: ['email', 'display_name', 'full_name', 'job_title', 'role'],
    filters: ['role', 'status', 'tenant_id'],
    editable: ['display_name', 'full_name', 'job_title', 'role', 'status', 'notification_preferences'],
    delete: false
  },
  sessions: {
    table: 'refresh_sessions',
    label: 'Users & Sessions',
    columns: ['id', 'tenant_id', 'user_id', 'expires_at', 'revoked_at', 'created_at', 'last_active_at', 'ip_address', 'user_agent'],
    search: ['user_id', 'ip_address', 'user_agent'],
    filters: ['tenant_id'],
    immutable: true
  },
  agent_versions: {
    table: 'agent_versions',
    label: 'Agent Versions & Prompts',
    columns: ['id', 'agent_code', 'version_label', 'model_id', 'system_prompt', 'max_tokens', 'temperature', 'timeout_seconds', 'max_retries', 'status', 'published_at', 'golden_set_score'],
    search: ['agent_code', 'version_label', 'model_id', 'system_prompt'],
    filters: ['agent_code', 'status'],
    editable: ['version_label', 'model_id', 'system_prompt', 'max_tokens', 'temperature', 'timeout_seconds', 'max_retries'],
    create: ['agent_code', 'version_label', 'model_id', 'system_prompt', 'max_tokens', 'temperature', 'timeout_seconds', 'max_retries'],
    delete: true,
    deleteConfirmation: 'DRAFT_ONLY'
  },
  licence_exceptions: {
    table: 'licence_exceptions',
    primaryKey: 'code',
    label: 'Licence Exceptions',
    columns: ['code', 'regime', 'name', 'full_text', 'description', 'eligible_eccn_prefixes', 'max_uses_per_month', 'requires_document', 'is_active'],
    search: ['code', 'regime', 'name', 'description'],
    filters: ['regime', 'is_active'],
    editable: ['regime', 'name', 'full_text', 'description', 'eligible_eccn_prefixes', 'max_uses_per_month', 'requires_document', 'is_active'],
    create: ['code', 'regime', 'name', 'full_text', 'description', 'eligible_eccn_prefixes', 'max_uses_per_month', 'requires_document', 'is_active'],
    delete: false
  },
  threshold_definitions: {
    table: 'threshold_definitions',
    primaryKey: 'code',
    label: 'Threshold Definitions',
    columns: ['code', 'label_key', 'data_type', 'platform_floor', 'platform_default', 'stricter_is'],
    search: ['code', 'label_key'],
    filters: ['data_type', 'stricter_is'],
    editable: ['platform_default'],
    delete: false
  },
  red_flag_rules: {
    table: 'lookup_values',
    label: 'Red Flag Rules',
    staticWhere: "type_code = 'RED_FLAG'",
    columns: ['id', 'value_code', 'label_key', 'sort_order', 'metadata', 'is_active'],
    search: ['value_code', 'label_key'],
    filters: ['is_active'],
    editable: ['value_code', 'label_key', 'sort_order', 'metadata', 'is_active'],
    create: ['value_code', 'label_key', 'sort_order', 'metadata', 'is_active'],
    delete: true,
    deleteConfirmation: 'DELETE_RECORD'
  },
  embargo_programs: {
    table: 'embargo_programs',
    primaryKey: 'code',
    label: 'Embargo Programs',
    columns: ['code', 'authority', 'name', 'is_comprehensive', 'effective_from'],
    search: ['code', 'authority', 'name'],
    filters: ['authority', 'is_comprehensive'],
    editable: ['authority', 'name', 'is_comprehensive', 'effective_from'],
    create: ['code', 'authority', 'name', 'is_comprehensive', 'effective_from'],
    delete: false
  },
  notification_rules: {
    table: 'notification_rules',
    label: 'Notification Rules',
    columns: ['id', 'event_code', 'recipient_rule', 'channels', 'template_key', 'is_urgent', 'is_active'],
    search: ['event_code', 'recipient_rule', 'template_key'],
    filters: ['event_code', 'is_urgent', 'is_active'],
    editable: ['event_code', 'recipient_rule', 'channels', 'template_key', 'is_urgent', 'is_active'],
    create: ['event_code', 'recipient_rule', 'channels', 'template_key', 'is_urgent', 'is_active'],
    delete: false
  },
  icp_programme: {
    table: 'icp_programme',
    label: 'ICP Programmes',
    columns: ['id', 'tenant_id', 'ceco_name', 'ceco_title', 'ceco_email', 'programme_status', 'next_review_due', 'created_at', 'updated_at'],
    search: ['ceco_name', 'ceco_email', 'programme_status'],
    filters: ['programme_status', 'tenant_id'],
    editable: ['ceco_user_id', 'ceco_name', 'ceco_title', 'ceco_email', 'appointment_date', 'bafa_form_reference', 'management_commitment_date', 'management_commitment_doc_id', 'notes', 'programme_status', 'last_reviewed_at', 'next_review_due'],
    create: ['tenant_id', 'ceco_user_id', 'ceco_name', 'ceco_title', 'ceco_email', 'appointment_date', 'bafa_form_reference', 'management_commitment_date', 'management_commitment_doc_id', 'notes', 'programme_status', 'next_review_due'],
    delete: false
  },
  icp_staff_records: {
    table: 'icp_staff_records',
    label: 'ICP Staff Records',
    columns: ['id', 'tenant_id', 'user_id', 'full_name', 'title', 'email', 'role_in_icp', 'qualification_verified', 'reliability_confirmed', 'appointed_date', 'is_active', 'created_at'],
    search: ['full_name', 'email', 'role_in_icp'],
    filters: ['role_in_icp', 'is_active', 'tenant_id'],
    editable: ['user_id', 'full_name', 'title', 'email', 'role_in_icp', 'qualification_verified', 'reliability_confirmed', 'reliability_confirmed_by', 'reliability_confirmed_at', 'appointed_date', 'deputises_for', 'is_active'],
    create: ['tenant_id', 'user_id', 'full_name', 'title', 'email', 'role_in_icp', 'appointed_date', 'is_active'],
    delete: true,
    deleteConfirmation: 'DELETE_RECORD'
  },
  icp_training_records: {
    table: 'icp_training_records',
    label: 'ICP Training Records',
    columns: ['id', 'tenant_id', 'staff_record_id', 'training_type', 'topic', 'provider', 'completed_date', 'certificate_stored', 'expiry_date', 'created_at'],
    search: ['training_type', 'topic', 'provider'],
    filters: ['training_type', 'tenant_id'],
    editable: ['training_type', 'topic', 'provider', 'completed_date', 'certificate_stored', 'certificate_doc_id', 'expiry_date'],
    create: ['tenant_id', 'staff_record_id', 'training_type', 'topic', 'provider', 'completed_date', 'certificate_stored', 'certificate_doc_id', 'expiry_date'],
    delete: true,
    deleteConfirmation: 'DELETE_RECORD'
  },
  icp_documents: {
    table: 'icp_documents',
    label: 'ICP Documents',
    columns: ['id', 'tenant_id', 'document_type', 'version', 'status', 'title', 'file_path', 'effective_date', 'superseded_date', 'created_at'],
    search: ['document_type', 'title', 'status'],
    filters: ['document_type', 'status', 'tenant_id'],
    immutable: true
  },
  icp_audit_logs: {
    table: 'icp_audit_logs',
    label: 'ICP Audit Logs',
    columns: ['id', 'tenant_id', 'audit_type', 'audit_scope', 'conducted_by_name', 'conducted_date', 'findings_summary', 'overall_result', 'next_audit_due', 'created_at'],
    search: ['audit_type', 'audit_scope', 'conducted_by_name', 'overall_result'],
    filters: ['audit_type', 'overall_result', 'tenant_id'],
    immutable: true
  },
  icp_corrective_actions: {
    table: 'icp_corrective_actions',
    label: 'ICP Corrective Actions',
    columns: ['id', 'tenant_id', 'audit_log_id', 'finding_description', 'criterion_reference', 'severity', 'assigned_to', 'due_date', 'resolved_date', 'status', 'created_at'],
    search: ['finding_description', 'criterion_reference', 'severity', 'status'],
    filters: ['severity', 'status', 'tenant_id'],
    editable: ['finding_description', 'criterion_reference', 'severity', 'assigned_to', 'assigned_by', 'due_date', 'resolved_date', 'resolution_description', 'effectiveness_assessment', 'effectiveness_confirmed_by', 'status'],
    delete: false
  },
  icp_whistleblower_reports: {
    table: 'icp_whistleblower_reports',
    label: 'Whistleblower Reports',
    columns: ['id', 'tenant_id', 'submitted_at', 'category', 'description', 'is_anonymous', 'status', 'reviewed_by', 'reviewed_at', 'resolution_notes'],
    search: ['category', 'description', 'status'],
    filters: ['category', 'status', 'tenant_id'],
    editable: ['status', 'reviewed_by', 'reviewed_at', 'resolution_notes'],
    immutableDelete: true
  },
  icp_audit_agent_findings: {
    table: 'icp_audit_agent_findings',
    label: 'Audit Agent Findings',
    columns: ['id', 'tenant_id', 'finding_type', 'severity', 'affected_count', 'recommendation', 'detail', 'created_at', 'resolved_at', 'resolution_notes'],
    search: ['finding_type', 'severity', 'recommendation', 'detail'],
    filters: ['finding_type', 'severity', 'tenant_id'],
    editable: ['resolved_at', 'resolved_by', 'resolution_notes'],
    delete: false
  },
  compliance_reports: {
    table: 'compliance_reports',
    label: 'Compliance Reports',
    columns: ['id', 'tenant_id', 'report_type', 'period_start', 'period_end', 'generated_by', 'generated_at', 'result_json', 'pdf_path'],
    search: ['report_type', 'pdf_path'],
    filters: ['report_type', 'tenant_id'],
    immutable: true
  },
  intelligence_reports: {
    table: 'intelligence_reports',
    label: 'Intelligence Reports',
    columns: ['id', 'tenant_id', 'period_start', 'period_end', 'risk_trend', 'report_json', 'generated_by', 'generated_at', 'pdf_path'],
    search: ['risk_trend', 'pdf_path'],
    filters: ['risk_trend', 'tenant_id'],
    immutable: true
  },
  audit_events: {
    table: 'audit_events',
    label: 'Audit Events',
    columns: ['id', 'sequence_no', 'tenant_id', 'case_id', 'event_type', 'actor_type', 'actor_id', 'before_state', 'after_state', 'rationale', 'occurred_at', 'entry_hash'],
    search: ['event_type', 'actor_type', 'rationale'],
    filters: ['event_type', 'tenant_id'],
    immutable: true
  },
  audit_retention_log: {
    table: 'audit_retention_log',
    label: 'Retention Log',
    columns: ['id', 'tenant_id', 'table_name', 'record_count', 'oldest_record_at', 'retention_policy_years', 'warning_threshold_days', 'approaching_deletion', 'checked_at'],
    search: ['table_name'],
    filters: ['table_name', 'tenant_id'],
    immutable: true
  }
};

function quoteIdentifier(identifier) {
  if (!IDENTIFIER_PATTERN.test(identifier)) throw new Error(`Unsafe identifier: ${identifier}`);
  return `"${identifier}"`;
}

function tableMeta(name) {
  const meta = TABLES[name];
  if (!meta) throw new ApiError(404, 'DATA_TABLE_NOT_FOUND');
  return meta;
}

function primaryKey(meta) {
  return meta.primaryKey || 'id';
}

function parseLimit(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 100) : 25;
}

function parsePage(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.max(parsed, 1) : 1;
}

function csv(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function filterWhere(meta, query, parameters) {
  const clauses = [];
  if (meta.staticWhere) clauses.push(meta.staticWhere);
  const search = String(query.search || '').trim();
  if (search && meta.search?.length) {
    const start = parameters.length + 1;
    const searchClauses = meta.search.map((column, index) => `CAST(${quoteIdentifier(column)} AS text) ILIKE $${start + index}`);
    meta.search.forEach(() => parameters.push(`%${search}%`));
    if (meta.extraSearch?.length) {
      const extraStart = parameters.length + 1;
      searchClauses.push(...meta.extraSearch.map((column, index) => `EXISTS (SELECT 1 FROM sanctions_entry_names WHERE entry_id = se."id" AND ${quoteIdentifier(column)} ILIKE $${extraStart + index})`));
      meta.extraSearch.forEach(() => parameters.push(`%${search}%`));
    }
    clauses.push(`(${searchClauses.join(' OR ')})`);
  }
  for (const column of meta.filters || []) {
    const value = query[`filter_${column}`] ?? query[column];
    if (value !== undefined && value !== '') {
      parameters.push(value);
      clauses.push(`${quoteIdentifier(column)}::text = $${parameters.length}`);
    }
  }
  const dateField = meta.dateField || meta.columns.find((column) => column.endsWith('_at') || column.endsWith('_date'));
  if (dateField && query.from) {
    parameters.push(query.from);
    clauses.push(`${quoteIdentifier(dateField)} >= $${parameters.length}::timestamptz`);
  }
  if (dateField && query.to) {
    parameters.push(query.to);
    clauses.push(`${quoteIdentifier(dateField)} < ($${parameters.length + 1}::date + INTERVAL '1 day')`);
    parameters.push(query.to);
  }
  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

function valueForColumn(value, column) {
  if (value === undefined) return undefined;
  if (value === '') return null;
  if (column === 'metadata' || column.endsWith('_json') || column === 'product_snapshot' || column === 'extracted_fields' || column === 'extracted_document' || column === 'compliance_flags' || column === 'after_state' || column === 'before_state') {
    return typeof value === 'string' ? JSON.parse(value) : value;
  }
  return value;
}

function permittedValues(meta, body, fields) {
  return fields.filter((field) => Object.prototype.hasOwnProperty.call(body || {}, field))
    .map((field) => ({ field, value: valueForColumn(body[field], field) }));
}

async function writeDataAudit(client, request, eventType, beforeState, afterState, rationale) {
  await writeAudit(client, {
    tenantId: null,
    actorType: 'USER',
    actorId: request.auth.user_id,
    eventType,
    beforeState,
    afterState,
    rationale
  });
}

async function relatedDetail(client, key, id) {
  if (key === 'sanctions_entries') {
    const [names, identifiers, matches] = await Promise.all([
      client.query('SELECT * FROM sanctions_entry_names WHERE entry_id = $1 ORDER BY id', [id]),
      client.query('SELECT * FROM sanctions_entry_identifiers WHERE entry_id = $1 ORDER BY id', [id]),
      client.query('SELECT id, tenant_id, case_id, party_id, status, top_score, screened_at FROM screening_results WHERE matched_entry_id = $1 ORDER BY screened_at DESC LIMIT 100', [id])
    ]);
    return { names: names.rows, identifiers: identifiers.rows, screening_matches: matches.rows };
  }
  if (key === 'compliance_cases') {
    const [parties, screening, events] = await Promise.all([
      client.query('SELECT cp.*, p.legal_name, p.arabic_name, p.country_code FROM case_parties cp JOIN parties p ON p.id = cp.party_id WHERE cp.case_id = $1', [id]),
      client.query('SELECT * FROM screening_results WHERE case_id = $1 ORDER BY screened_at DESC', [id]),
      client.query('SELECT * FROM audit_events WHERE case_id = $1 ORDER BY sequence_no DESC LIMIT 100', [id])
    ]);
    return { parties: parties.rows, screening_results: screening.rows, audit_events: events.rows };
  }
  if (key === 'parties') {
    const [cases, screening] = await Promise.all([
      client.query('SELECT c.id, c.case_ref, c.state, c.created_at, cp.party_role FROM case_parties cp JOIN compliance_cases c ON c.id = cp.case_id WHERE cp.party_id = $1 ORDER BY c.created_at DESC', [id]),
      client.query('SELECT * FROM screening_results WHERE party_id = $1 ORDER BY screened_at DESC LIMIT 100', [id])
    ]);
    return { case_history: cases.rows, screening_history: screening.rows };
  }
  if (key === 'agent_versions') {
    const stats = await client.query(`SELECT COUNT(car.id)::int AS runs, COUNT(*) FILTER (WHERE car.status = 'FAILED')::int AS failures, ROUND(AVG(cr.confidence), 2) AS average_confidence FROM classification_agent_runs car LEFT JOIN classification_results cr ON cr.id = car.classification_result_id WHERE car.agent_version_id = $1`, [id]);
    return { performance: stats.rows[0] };
  }
  return {};
}

function renderMetadata() {
  return Object.fromEntries(Object.entries(TABLES).map(([key, meta]) => [key, {
    key,
    label: meta.label,
    columns: meta.displayColumns || meta.columns,
    search: meta.search || [],
    filters: meta.filters || [],
    editable: meta.editable || [],
    create: meta.create || [],
    immutable: Boolean(meta.immutable),
    immutableDelete: Boolean(meta.immutableDelete),
    canDelete: Boolean(meta.delete),
    deleteConfirmation: meta.deleteConfirmation || 'DELETE_RECORD'
  }]));
}

function selectSql(meta) {
  const columns = meta.columns.map(quoteIdentifier).join(', ');
  return meta.extraSelect ? `${columns}, ${meta.extraSelect}` : columns;
}

function fromSql(meta) {
  return meta.extraSelect ? `${quoteIdentifier(meta.table)} AS se` : quoteIdentifier(meta.table);
}

function adminDataRouter({ middleware }) {
  const router = express.Router();
  const platformChain = [middleware.authenticate, middleware.requirePlatformAdmin, middleware.openPlatformTransaction];

  router.get('/meta', ...platformChain, asyncHandler(async (request, response) => {
    await complete(request, response, async () => ({ tables: renderMetadata() }));
  }));

  router.get('/search/global', ...platformChain, asyncHandler(async (request, response) => {
    await complete(request, response, async (client) => {
      const query = String(request.query.q || '').trim();
      if (query.length < 3) return { query, groups: {} };
      const groups = {};
      for (const [key, meta] of Object.entries(TABLES)) {
        if (!meta.search?.length || meta.table === 'refresh_sessions') continue;
        const parameters = [];
        const where = filterWhere(meta, { search: query }, parameters);
        const result = await client.query(`SELECT ${selectSql(meta)} FROM ${fromSql(meta)} ${where} ORDER BY 1 LIMIT 5`, parameters);
        if (result.rows.length) groups[key] = { label: meta.label, rows: result.rows };
      }
      return { query, groups };
    });
  }));

  router.get('/:table/export', ...platformChain, asyncHandler(async (request, response) => {
    const meta = tableMeta(request.params.table);
    await completeCsv(request, response, async (client) => {
      const parameters = [];
      const where = filterWhere(meta, request.query, parameters);
      const result = await client.query(`SELECT ${selectSql(meta)} FROM ${fromSql(meta)} ${where} ORDER BY 1 LIMIT 20000`, parameters);
      const header = meta.columns.join(',');
      const body = result.rows.map((row) => meta.columns.map((column) => csv(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])).join(','));
      return [header, ...body].join('\n');
    }, `${request.params.table}-export.csv`);
  }));

  router.get('/:table/:id', ...platformChain, asyncHandler(async (request, response) => {
    const meta = tableMeta(request.params.table);
    await complete(request, response, async (client) => {
      const result = await client.query(`SELECT ${selectSql(meta)} FROM ${fromSql(meta)} WHERE ${quoteIdentifier(primaryKey(meta))} = $1`, [request.params.id]);
      if (!result.rows[0]) throw new ApiError(404, 'DATA_RECORD_NOT_FOUND');
      return { record: { ...result.rows[0], ...(await relatedDetail(client, request.params.table, request.params.id)) }, metadata: renderMetadata()[request.params.table] };
    });
  }));

  router.get('/:table', ...platformChain, asyncHandler(async (request, response) => {
    const meta = tableMeta(request.params.table);
    await complete(request, response, async (client) => {
      if (meta.virtual) return { rows: [], total: 0, page: 1, limit: 25, metadata: renderMetadata()[request.params.table] };
      const parameters = [];
      const where = filterWhere(meta, request.query, parameters);
      const limit = parseLimit(request.query.limit);
      const page = parsePage(request.query.page);
      const sort = meta.columns.includes(request.query.sort) ? request.query.sort : meta.columns[0];
      const order = String(request.query.order).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
      const count = await client.query(`SELECT COUNT(*)::int AS total FROM ${fromSql(meta)} ${where}`, parameters);
      const offset = (page - 1) * limit;
      const rows = await client.query(`SELECT ${selectSql(meta)} FROM ${fromSql(meta)} ${where} ORDER BY ${quoteIdentifier(sort === 'name' ? 'source_ref' : sort)} ${order} LIMIT $${parameters.length + 1} OFFSET $${parameters.length + 2}`, [...parameters, limit, offset]);
      return { rows: rows.rows, total: count.rows[0].total, page, limit, metadata: renderMetadata()[request.params.table] };
    });
  }));

  router.post('/:table', ...platformChain, asyncHandler(async (request, response) => {
    const meta = tableMeta(request.params.table);
    if (!meta.create?.length) throw new ApiError(409, meta.immutable ? 'IMMUTABLE_RECORD' : 'DATA_CREATE_NOT_ALLOWED');
    await complete(request, response, async (client) => {
      const values = permittedValues(meta, request.body, meta.create);
      if (!values.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: meta.create });
      const fields = values.map(({ field }) => field);
      const params = values.map(({ value }) => value);
      if (meta.table !== 'lookup_values' && meta.columns.includes('id') && !fields.includes('id') && !['users', 'tenants'].includes(request.params.table)) {
        fields.unshift('id'); params.unshift(crypto.randomUUID());
      }
      const result = await client.query(`INSERT INTO ${quoteIdentifier(meta.table)} (${fields.map(quoteIdentifier).join(', ')}) VALUES (${fields.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING *`, params);
      await writeDataAudit(client, request, 'ADMIN_DATA_CREATE', null, result.rows[0], `Created ${request.params.table} record`);
      return { record: result.rows[0] };
    }, 201);
  }));

  router.patch('/:table/:id', ...platformChain, asyncHandler(async (request, response) => {
    const meta = tableMeta(request.params.table);
    if (!meta.editable?.length) throw new ApiError(409, meta.immutable ? 'IMMUTABLE_RECORD' : 'DATA_UPDATE_NOT_ALLOWED');
    await complete(request, response, async (client) => {
      const current = await client.query(`SELECT * FROM ${quoteIdentifier(meta.table)} WHERE ${quoteIdentifier(primaryKey(meta))} = $1`, [request.params.id]);
      if (!current.rows[0]) throw new ApiError(404, 'DATA_RECORD_NOT_FOUND');
      if (request.params.table === 'agent_versions' && current.rows[0].status !== 'DRAFT') throw new ApiError(409, 'PUBLISHED_VERSION_IMMUTABLE');
      const values = permittedValues(meta, request.body, meta.editable);
      if (!values.length) throw new ApiError(400, 'VALIDATION_FAILED', { fields: meta.editable });
      const params = values.map(({ value }) => value);
      params.push(request.params.id);
      const result = await client.query(`UPDATE ${quoteIdentifier(meta.table)} SET ${values.map(({ field }, index) => `${quoteIdentifier(field)} = $${index + 1}`).join(', ')} WHERE ${quoteIdentifier(primaryKey(meta))} = $${params.length} RETURNING *`, params);
      await writeDataAudit(client, request, 'ADMIN_DATA_UPDATE', current.rows[0], result.rows[0], `Updated ${request.params.table} record`);
      return { record: result.rows[0] };
    });
  }));

  router.delete('/:table/:id', ...platformChain, asyncHandler(async (request, response) => {
    const meta = tableMeta(request.params.table);
    if (!meta.delete) throw new ApiError(409, meta.immutableDelete || meta.immutable ? 'IMMUTABLE_RECORD' : 'DATA_DELETE_NOT_ALLOWED');
    await complete(request, response, async (client) => {
      const current = await client.query(`SELECT * FROM ${quoteIdentifier(meta.table)} WHERE ${quoteIdentifier(primaryKey(meta))} = $1`, [request.params.id]);
      if (!current.rows[0]) throw new ApiError(404, 'DATA_RECORD_NOT_FOUND');
      const expected = meta.deleteConfirmation === 'CASE_REF' ? current.rows[0].case_ref : meta.deleteConfirmation === 'DRAFT_ONLY' ? 'DELETE_DRAFT' : 'DELETE_RECORD';
      if (request.body?.confirmation !== expected) throw new ApiError(400, 'DELETE_CONFIRMATION_REQUIRED', { expected });
      if (request.params.table === 'agent_versions' && current.rows[0].status !== 'DRAFT') throw new ApiError(409, 'PUBLISHED_VERSION_IMMUTABLE');
      if (request.params.table === 'compliance_cases') {
        const audit = await client.query('SELECT 1 FROM audit_events WHERE case_id = $1 LIMIT 1', [request.params.id]);
        if (audit.rows[0]) throw new ApiError(409, 'CASE_HAS_IMMUTABLE_AUDIT_HISTORY');
      }
      await client.query(`DELETE FROM ${quoteIdentifier(meta.table)} WHERE ${quoteIdentifier(primaryKey(meta))} = $1`, [request.params.id]);
      await writeDataAudit(client, request, 'ADMIN_DATA_DELETE', current.rows[0], null, `Deleted ${request.params.table} record`);
      return { deleted: true, id: request.params.id };
    });
  }));

  return router;
}

async function complete(request, response, operation, status = 200) {
  const client = response.locals.dbClient;
  try {
    const result = await operation(client);
    await client.query('COMMIT');
    client.release();
    response.locals.dbClient = null;
    response.status(status).json(result);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    response.locals.dbClient = null;
    throw error;
  }
}

async function completeCsv(request, response, operation, filename) {
  const client = response.locals.dbClient;
  try {
    const result = await operation(client);
    await client.query('COMMIT');
    client.release();
    response.locals.dbClient = null;
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    response.send(result);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    response.locals.dbClient = null;
    throw error;
  }
}

module.exports = { TABLES, adminDataRouter };