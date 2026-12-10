'use strict';

// BAFA ICP Section 5 red-flag & diversion-risk detection agent.
//
// Evaluates the case facts against the active RED_FLAG rule catalogue
// (lookup_values, type_code = 'RED_FLAG') and records which indicators fire,
// with a short rationale, in case_red_flag_assessments. This is advisory: the
// assessment is attributed to the system (assessed_by = NULL) and left with
// investigation_completed = FALSE so a COMPLIANCE_OFFICER still adjudicates —
// "the platform recommends and evidences; the officer determines".

const { callAIAgent, extractJson } = require('./services/aiClient');

function parseMetadata(value) {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value || '{}'); } catch { return {}; }
}

async function loadRules(client) {
  const result = await client.query(
    `SELECT value_code, label_key, metadata
       FROM lookup_values
      WHERE type_code = 'RED_FLAG' AND is_active = TRUE
      ORDER BY sort_order`
  );
  return result.rows.map((row) => {
    const meta = parseMetadata(row.metadata);
    return {
      code: row.value_code,
      key: row.label_key,
      category: meta.category || null,
      severity: meta.severity || 'MEDIUM',
      bafa_section: meta.bafa_section || null,
      requires_notification: meta.requires_notification === true
    };
  });
}

// Compact, model-friendly summary of the facts a red-flag reviewer would weigh.
// Mirrors the shape returned by licence.loadContext: { caseRecord, country,
// parties, owners, products, screenings }.
function buildFacts(context) {
  const c = context.caseRecord || {};
  const country = context.country || {};
  const parties = (context.parties || []).map((p) =>
    `- ${p.party_role || 'PARTY'}: ${p.legal_name || '—'} (${p.country_code || '—'})${p.registration_no ? `, reg ${p.registration_no}` : ''}${p.website ? `, web ${p.website}` : ''}`
  );
  const products = (context.products || []).map((p) =>
    `- ${p.name || p.part_number || 'product'}: ECCN ${p.eccn || (p.is_ear99 ? 'EAR99' : '—')}${p.description ? ` — ${String(p.description).slice(0, 120)}` : ''}`
  );
  const hits = (context.screenings || []).map((h) =>
    `- ${h.screened_name || h.party_name || 'party'}: ${h.status} (score ${h.match_score ?? '—'})`
  );
  return [
    `Destination: ${country.code || c.destination_country || '—'} (${country.name || '—'}), diversion risk ${country.diversion_risk ?? '—'}, comprehensive embargo: ${country.comprehensive_embargo ? 'YES' : 'no'}`,
    `Stated end use: ${c.declared_end_use || c.stated_end_use || '—'}`,
    `Incoterms: ${c.incoterms || '—'}, planned ship date: ${c.planned_ship_date || '—'}`,
    `Parties:\n${parties.join('\n') || '  (none)'}`,
    `Products:\n${products.join('\n') || '  (none)'}`,
    `Sanctions screening hits:\n${hits.join('\n') || '  (none)'}`
  ].join('\n');
}

// Map model output back onto the canonical rule catalogue so only known
// RF-xxx indicators are persisted (the model classifies; the catalogue governs).
function reconcileFlags(modelFlags, rules) {
  const byCode = new Map(rules.map((r) => [r.code, r]));
  const out = [];
  for (const raw of Array.isArray(modelFlags) ? modelFlags : []) {
    const code = String(raw.code || raw.rule_code || '').trim().toUpperCase();
    const rule = byCode.get(code);
    if (!rule) continue; // ignore anything outside the governed catalogue
    out.push({
      code: rule.code,
      key: rule.key,
      category: rule.category,
      severity: rule.severity,
      bafa_section: rule.bafa_section,
      requires_notification: rule.requires_notification,
      description: String(raw.description || raw.rationale || rule.key).slice(0, 400),
      source: 'AGENT'
    });
  }
  return out;
}

// Returns { flags, flagCount, bafaNotificationRequired, assessmentId }.
async function detectRedFlags(client, { tenantId, caseId, context, config = {} }) {
  const rules = await loadRules(client);

  let modelFlags = [];
  if (rules.length) {
    const systemPrompt = [
      'You are a BAFA Internal Compliance Programme (ICP) Section 5 red-flag detection agent for export control.',
      'You are given a fixed catalogue of red-flag indicators and the facts of a single export case.',
      'Decide which indicators are present based ONLY on the facts provided — do not invent facts.',
      'Be conservative: only flag an indicator when the facts genuinely support it.',
      'Respond with STRICT JSON: {"flags":[{"code":"RF-00X","description":"why this indicator fires, citing the fact"}]}.',
      'If no indicators are present, return {"flags":[]}.'
    ].join(' ');
    const catalogue = rules
      .map((r) => `${r.code} [${r.severity}] ${r.key}${r.category ? ` (${r.category})` : ''}`)
      .join('\n');
    const userPrompt = `RED FLAG CATALOGUE:\n${catalogue}\n\nCASE FACTS:\n${buildFacts(context)}`;
    try {
      const response = await callAIAgent({
        systemPrompt,
        userPrompt,
        maxTokens: 1200,
        agent_type: 'RED_FLAG',
        config
      });
      const parsed = extractJson(response.text);
      modelFlags = Array.isArray(parsed?.flags) ? parsed.flags : [];
    } catch {
      // Model/provider failure must not stall the pipeline. Record an empty
      // assessment so the case proceeds; the officer gate still applies.
      modelFlags = [];
    }
  }

  const flags = reconcileFlags(modelFlags, rules);
  const flagCount = flags.length;
  const bafaNotificationRequired = flags.some((f) => f.requires_notification);

  const existing = await client.query(
    `SELECT id FROM case_red_flag_assessments WHERE case_id = $1 AND tenant_id = $2`,
    [caseId, tenantId]
  );
  const flagsJson = JSON.stringify(flags);
  let row;
  if (existing.rows[0]) {
    row = await client.query(
      `UPDATE case_red_flag_assessments
          SET flags_identified = $3::jsonb, flag_count = $4,
              bafa_notification_required = $5, assessed_by = NULL,
              assessed_at = now(), updated_at = now()
        WHERE case_id = $1 AND tenant_id = $2
        RETURNING id`,
      [caseId, tenantId, flagsJson, flagCount, bafaNotificationRequired]
    );
  } else {
    row = await client.query(
      `INSERT INTO case_red_flag_assessments
         (case_id, tenant_id, assessed_by, flags_identified, flag_count,
          investigation_completed, bafa_notification_required)
       VALUES ($1, $2, NULL, $3::jsonb, $4, FALSE, $5)
       RETURNING id`,
      [caseId, tenantId, flagsJson, flagCount, bafaNotificationRequired]
    );
  }

  return { flags, flagCount, bafaNotificationRequired, assessmentId: row.rows[0].id };
}

module.exports = { detectRedFlags, loadRules };
