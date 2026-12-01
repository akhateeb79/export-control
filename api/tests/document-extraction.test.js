'use strict';

const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const http = require('node:http');
const test = require('node:test');
const { createApp } = require('../app');
const { createPool } = require('../db');
const { parseExtractionResponse } = require('../services/extractionParser');
const { extractDocumentFields } = require('../services/documentExtraction');

const TEST_PASSWORD = 'Document-Extraction-Test-Password!';

function uuid() {
  return crypto.randomUUID();
}

function simplePdf(text) {
  const escaped = text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(`BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`, 'utf8')} >>\nstream\nBT /F1 12 Tf 72 720 Td (${escaped}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets[index + 1] = Buffer.byteLength(pdf, 'utf8');
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

test('document extraction parser handles the supported agent response variants', async () => {
  const field = (name = 'exporter_name', value = 'Gulf Trading Co', confidence = 0.95) => ({
    field: name,
    value,
    confidence_score: confidence,
    source_text: value
  });
  const valid = JSON.stringify([field()]);
  assert.equal(parseExtractionResponse(`\`\`\`json\n${valid}\n\`\`\``).success, true);
  assert.equal(parseExtractionResponse(`Here are the extracted fields: ${valid} I hope this helps.`).success, true);
  assert.equal(parseExtractionResponse(JSON.stringify({ fields: [field()] })).success, true);
  assert.equal(parseExtractionResponse('[{"field":"exporter_name","value":"Gulf Trading Co","confidence_score":0.95').success, true);
  assert.equal(parseExtractionResponse(JSON.stringify([field('exporter_name', 'Gulf Trading Co', '0.85')])).fields[0].confidence_score, 0.85);
  assert.equal(parseExtractionResponse(JSON.stringify([{ field: 'exporter_name', value: 'Gulf Trading Co' }])).fields[0].confidence_score, 0.5);
  const unknown = parseExtractionResponse(JSON.stringify([field('unknown_field', 'ignored'), field('product_description', 'Laser')]));
  assert.deepEqual(unknown.fields.map((item) => item.field), ['product_description']);
  assert.equal(parseExtractionResponse(JSON.stringify([field('product_description', null, 0.2)])).success, false);
  assert.equal(parseExtractionResponse('[]').success, false);
  assert.equal(parseExtractionResponse('This is an explanation, not JSON.').success, false);
  assert.equal(parseExtractionResponse('لا توجد بيانات').success, false);
  assert.equal(parseExtractionResponse(JSON.stringify([field()])).extraction_status, 'PARTIAL');
  assert.equal(parseExtractionResponse(JSON.stringify([field(), field('product_description', 'Laser'), field('quantity', '4 units')])).extraction_status, 'SUCCESS');
  const quotedComma = parseExtractionResponse('```json\n[{"field":"exporter_name","value":"Gulf","source_text":"comma,}","confidence_score":0.9,},]\n```');
  assert.equal(quotedComma.fields[0].source_text, 'comma,}');

  let calls = 0;
  const retry = await extractDocumentFields({
    agent: { system_prompt: 'full prompt', max_tokens: 100, model_id: 'test', timeout_seconds: 5 },
    input: { document_text: 'Exporter: Gulf Trading Co' },
    config: {},
    modelClient: async ({ retry: isRetry }) => {
      calls += 1;
      return isRetry ? [field(), field('product_description', 'Laser'), field('quantity', '4 units')] : 'not JSON';
    }
  });
  assert.equal(calls, 2);
  assert.equal(retry.retry_used, true);
  assert.equal(retry.attempts.length, 2);
});

test('DOCUMENT v6 parser preserves document type, all line items, and compliance flags', () => {
  const lineItems = Array.from({ length: 10 }, (_, index) => ({
    line_number: index + 1,
    description: { value: `Product ${index + 1}`, confidence: 0.9 },
    quantity: { value: String(index + 1), confidence: 0.9 },
    unit: { value: 'EA', confidence: 0.9 }
  }));
  const parsed = parseExtractionResponse(JSON.stringify({
    document_type: 'COMMERCIAL_INVOICE',
    document_language: ['en', 'de'],
    header: {
      exporter_name: { value: 'BEKA Heiz- und Kühlmatten GmbH', confidence: 0.97, source_language: 'de' },
      declared_end_use: { value: 'Civilian industrial installation', confidence: 0.91 }
    },
    line_items: lineItems,
    line_item_count: 10,
    compliance_flags: []
  }));
  assert.equal(parsed.success, true);
  assert.equal(parsed.document.document_type, 'COMMERCIAL_INVOICE');
  assert.deepEqual(parsed.document.document_language, ['en', 'de']);
  assert.equal(parsed.line_items.length, 10);
  assert.equal(parsed.document.line_item_count_mismatch, undefined);
  assert.equal(parsed.compliance_flags.length, 0);

  const euc = parseExtractionResponse(JSON.stringify({
    document_type: 'END_USER_CERTIFICATE',
    header: {
      declared_end_use: { value: 'Full civilian end-use statement', confidence: 0.98 },
      non_reexport_commitment: { value: 'true', confidence: 0.95 }
    },
    line_items: []
  }));
  assert.equal(euc.document.document_type, 'END_USER_CERTIFICATE');
  assert.equal(euc.document.header.declared_end_use.value, 'Full civilian end-use statement');

  const flagged = parseExtractionResponse(JSON.stringify({
    document_type: 'COMMERCIAL_INVOICE',
    header: { destination_country: { value: 'IR', confidence: 0.99 } },
    line_items: [{ line_number: 1, description: { value: 'Military night vision equipment', confidence: 0.99 } }],
    compliance_flags: [
      { flag_type: 'SANCTIONED_COUNTRY_INDICATOR', description: 'Destination requires review', severity: 'CRITICAL' },
      { flag_type: 'MILITARY_INDICATOR', description: 'Military equipment wording', severity: 'CRITICAL' }
    ]
  }));
  assert.equal(flagged.compliance_flags.length, 2);
  assert.equal(flagged.compliance_flags.every((flag) => flag.severity === 'CRITICAL'), true);
});

test('v5 flat-array parser preserves duplicate field instances', () => {
  const parsed = parseExtractionResponse(JSON.stringify([
    { field: 'product_description', value: 'First product', confidence_score: 0.9 },
    { field: 'product_description', value: 'Second product', confidence_score: 0.9 },
    { field: 'part_number', value: 'PART-001', confidence_score: 0.9 },
    { field: 'part_number', value: 'PART-002', confidence_score: 0.9 }
  ]));
  assert.equal(parsed.success, true);
  assert.deepEqual(
    parsed.fields.filter((field) => field.field === 'product_description').map((field) => field.value),
    ['First product', 'Second product']
  );
  assert.deepEqual(
    parsed.fields.filter((field) => field.field === 'part_number').map((field) => field.value),
    ['PART-001', 'PART-002']
  );
});

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function request(baseUrl, path, options = {}) {
  const { cookies, ...fetchOptions } = options;
  const headers = { Accept: 'application/json', ...(fetchOptions.headers || {}) };
  if (fetchOptions.body && !(fetchOptions.body instanceof FormData)) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}${path}`, {
    ...fetchOptions,
    headers,
    ...(cookies ? { headers: { ...headers, cookie: cookies } } : {})
  });
  const body = await response.json();
  const setCookies = response.headers.getSetCookie?.() || [];
  const cookieJar = new Map(String(cookies || '').split(';').map((entry) => entry.trim().split('=').slice(0, 2)).filter(([name, value]) => name && value));
  for (const setCookie of setCookies) {
    const [name, value] = setCookie.split(';', 1)[0].split('=');
    if (name) cookieJar.set(name, value);
  }
  return {
    status: response.status,
    body,
    cookies: [...cookieJar.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
  };
}

test('document extraction reads a PDF, applies accepted fields, and audits every field', async () => {
  const run = uuid();
  const tenantId = uuid();
  const userId = uuid();
  const caseId = uuid();
  const partyId = uuid();
  const config = {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET || process.env.SESSION_SECRET,
    refreshSecret: `${process.env.JWT_SECRET || process.env.SESSION_SECRET}:refresh`,
    matchingServiceUrl: '',
    anthropicApiKey: null,
    anthropicBaseUrl: '',
    classificationWorkerEnabled: false,
    classificationWorkerPollMs: 100,
    listFreshnessHours: 720,
    requiredListSources: ['OFAC_SDN'],
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1_000,
    accessTokenTtl: '15m',
    refreshTokenTtl: '7d'
  };
  assert.ok(config.jwtSecret);
  const email = `document-officer-${run}@example.test`;
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12);
  const pool = createPool(config);
  const seed = await pool.connect();
  try {
    await seed.query('BEGIN');
    await seed.query(
      `INSERT INTO tenants (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
      [tenantId, `Document Extraction ${run}`]
    );
    await seed.query(
      `INSERT INTO users (id, tenant_id, email, role, display_name)
       VALUES ($1, $2, $3, 'COMPLIANCE_OFFICER', 'Document Test Officer')`,
      [userId, tenantId, email]
    );
    await seed.query(
      `INSERT INTO auth_credentials (user_id, tenant_id, email, password_hash)
       VALUES ($1, $2, $3, $4)`,
      [userId, tenantId, email, passwordHash]
    );
    await seed.query(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status, period_start, period_end)
       VALUES ($1, $2, 'PROFESSIONAL', 'ACTIVE', CURRENT_DATE - 1, CURRENT_DATE + 30)`,
      [uuid(), tenantId]
    );
    await seed.query(
      `INSERT INTO parties (id, tenant_id, legal_name, name_script, country_code)
       VALUES ($1, $2, 'Existing Applicant', 'LATIN', 'AE')`,
      [partyId, tenantId]
    );
    await seed.query(
      `INSERT INTO compliance_cases (
         id, tenant_id, case_ref, state, destination_country, stated_end_use, retention_until
       ) VALUES ($1, $2, $3, 'DRAFT', 'AE', 'Existing end use', CURRENT_DATE + 5)`,
      [caseId, tenantId, `DOC-${run}`]
    );
    await seed.query(
      `INSERT INTO case_parties (id, tenant_id, case_id, party_id, party_role)
       VALUES ($1, $2, $3, $4, 'INITIATOR')`,
      [uuid(), tenantId, caseId, partyId]
    );
    await seed.query('COMMIT');
  } catch (error) {
    await seed.query('ROLLBACK');
    throw error;
  } finally {
    seed.release();
  }

  const modelClient = async ({ agent, input }) => {
    assert.equal(agent.agent_code, 'DOCUMENT');
    assert.match(input.document_text, /Exporter: Gulf Trade LLC/);
    return [
       {
         field: 'exporter_name',
         value: 'Gulf Trade LLC',
         confidence_score: 0.98,
         source_text: 'Exporter: Gulf Trade LLC / شركة الخليج للتجارة',
         source_language: 'both',
         arabic_value: 'شركة الخليج للتجارة',
         english_value: 'Gulf Trade LLC',
         bilingual_mismatch: false
       },
      { field: 'product_description', value: 'Industrial laser assembly', confidence_score: 0.92, source_text: 'Goods: Industrial laser assembly' },
      { field: 'part_number', value: 'LASER-9000', confidence_score: 0.95, source_text: 'Part No: LASER-9000' },
      { field: 'quantity', value: '4 units', confidence_score: 0.91, source_text: 'Quantity: 4 units' },
      { field: 'destination_country', value: 'AE', confidence_score: 0.99, source_text: 'Destination: AE' },
      { field: 'declared_end_use', value: 'Industrial measurement', confidence_score: 0.88, source_text: 'End use: Industrial measurement' }
    ];
  };
  const app = createApp({ config, pool, modelClient });
  const server = http.createServer(app);
  const baseUrl = await startServer(server);
  try {
    const login = await request(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: TEST_PASSWORD })
    });
    assert.equal(login.status, 200);

    const form = new FormData();
    form.append('document_type', 'INVOICE');
    form.append('file', new Blob([simplePdf('Exporter: Gulf Trade LLC | Goods: Industrial laser assembly | Part No: LASER-9000 | Quantity: 4 units | Destination: AE | End use: Industrial measurement')], { type: 'application/pdf' }), 'invoice.pdf');
    const upload = await request(baseUrl, `/api/v1/cases/${caseId}/documents`, {
      method: 'POST',
      cookies: login.cookies,
      body: form
    });
    assert.equal(upload.status, 201);
    const documentId = upload.body.document.id;

    const extraction = await request(baseUrl, `/api/v1/cases/${caseId}/documents/${documentId}/extract`, {
      method: 'POST',
      cookies: login.cookies
    });
    assert.equal(extraction.status, 200, JSON.stringify(extraction.body));
    assert.equal(extraction.body.fields.length, 6);
    assert.equal(extraction.body.fields[0].source_text, 'Exporter: Gulf Trade LLC / شركة الخليج للتجارة');
    assert.equal(extraction.body.agent_version_id, '00000000-0000-0000-0000-000000000610');
    assert.equal(extraction.body.fields[0].source_language, 'both');
    assert.equal(extraction.body.fields[0].arabic_value, 'شركة الخليج للتجارة');

    const applied = await request(baseUrl, `/api/v1/cases/${caseId}/documents/${documentId}/apply-extraction`, {
      method: 'POST',
      cookies: login.cookies,
      body: JSON.stringify({
        accepted_fields: [
          { field: 'exporter_name', value: 'Gulf Trade LLC' },
          { field: 'product_description', value: 'Industrial laser assembly' },
          { field: 'part_number', value: 'LASER-9000' },
          { field: 'quantity', value: '4 units' },
          { field: 'destination_country', value: 'AE' },
          { field: 'declared_end_use', value: 'Industrial measurement' }
        ]
      })
    });
    assert.equal(applied.status, 200);
    assert.equal(applied.body.case.product_description, 'Industrial laser assembly');
    assert.equal(applied.body.case.product_part_number, 'LASER-9000');
    assert.equal(applied.body.case.quantity, '4 units');
    assert.equal(applied.body.case.declared_end_use, 'Industrial measurement');
    assert.equal(applied.body.case.stated_end_use, 'Industrial measurement');
    assert.equal(applied.body.applied_fields.length, 6);

    const stored = await pool.query(
      `SELECT extraction_status, extraction_agent_version_id, extraction_reviewed_by,
              extraction_reviewed_at, extraction_confidence_avg
         FROM case_documents WHERE id = $1`,
      [documentId]
    );
    assert.equal(stored.rows[0].extraction_status, 'APPLIED');
    assert.equal(stored.rows[0].extraction_agent_version_id, '00000000-0000-0000-0000-000000000610');
    assert.equal(stored.rows[0].extraction_reviewed_by, userId);
    assert.ok(stored.rows[0].extraction_reviewed_at);
    assert.equal(Number(stored.rows[0].extraction_confidence_avg), 0.94);

    const createdParty = await pool.query(
      `SELECT p.legal_name, p.arabic_name
         FROM parties p
         JOIN case_parties cp ON cp.party_id = p.id AND cp.tenant_id = p.tenant_id
        WHERE cp.tenant_id = $1 AND cp.case_id = $2 AND cp.party_role = 'EXPORTER'`,
      [tenantId, caseId]
    );
    assert.equal(createdParty.rows[0].legal_name, 'Gulf Trade LLC');
    assert.equal(createdParty.rows[0].arabic_name, 'شركة الخليج للتجارة');

    const audits = await pool.query(
      `SELECT event_type, after_state
         FROM audit_events
        WHERE tenant_id = $1 AND case_id = $2
          AND event_type IN ('DOCUMENT_EXTRACTION', 'FIELD_APPLIED_FROM_EXTRACTION')
        ORDER BY sequence_no`,
      [tenantId, caseId]
    );
    assert.equal(audits.rows.filter((row) => row.event_type === 'DOCUMENT_EXTRACTION').length, 1);
    assert.equal(audits.rows.filter((row) => row.event_type === 'FIELD_APPLIED_FROM_EXTRACTION').length, 6);
    assert.equal(audits.rows.find((row) => row.event_type === 'FIELD_APPLIED_FROM_EXTRACTION').after_state.field, 'exporter_name');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});