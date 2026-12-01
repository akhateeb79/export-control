'use strict';

const KNOWN_FIELDS = new Set([
  'exporter_name',
  'exporter_country',
  'consignee_name',
  'consignee_country',
  'end_user_name',
  'end_user_country',
  'product_description',
  'part_number',
  'quantity',
  'declared_end_use',
  'destination_country',
  'unit_value',
  'total_value',
  'currency',
  'incoterms',
  'ship_date',
  'invoice_number',
  'country_of_origin'
]);

const WRAPPER_KEYS = ['fields', 'results', 'data', 'extractions'];
const DOCUMENT_TYPES = new Set([
  'COMMERCIAL_INVOICE', 'PROFORMA_INVOICE', 'ORDER_CONFIRMATION', 'PURCHASE_ORDER',
  'PACKING_LIST', 'DELIVERY_NOTE', 'BILL_OF_LADING', 'SEA_WAYBILL', 'AIR_WAYBILL',
  'END_USER_CERTIFICATE', 'END_USER_STATEMENT', 'EXPORT_LICENCE', 'IMPORT_PERMIT',
  'CERTIFICATE_OF_ORIGIN', 'DANGEROUS_GOODS_DECLARATION', 'TEST_REPORT', 'MSDS',
  'INSURANCE_CERTIFICATE', 'LETTER_OF_CREDIT', 'INSPECTION_CERTIFICATE', 'QUOTATION',
  'DEBIT_CREDIT_NOTE', 'OTHER', 'UNKNOWN'
]);
const DOCUMENT_LANGUAGES = new Set(['en', 'ar', 'de', 'fr', 'zh', 'ja', 'ko', 'es', 'other']);
const FLAG_SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

function removeTrailingJsonCommas(value) {
  let output = '';
  let inString = false;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === '"' && !escaped) inString = !inString;
    if (!inString && character === ',') {
      let next = index + 1;
      while (next < value.length && /\s/.test(value[next])) next += 1;
      if (value[next] === '}' || value[next] === ']') continue;
    }
    output += character;
    escaped = character === '\\' && !escaped;
    if (character !== '\\') escaped = false;
  }
  return output;
}

function stripFences(value) {
  return String(value || '')
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
}

function balancedClosers(value) {
  const stack = [];
  let inString = false;
  let escaped = false;
  for (const character of value) {
    if (character === '"' && !escaped) {
      inString = !inString;
    } else if (!inString && (character === '{' || character === '[')) {
      stack.push(character);
    } else if (!inString && (character === '}' || character === ']')) {
      const expected = character === '}' ? '{' : '[';
      if (stack.at(-1) === expected) stack.pop();
    }
    escaped = character === '\\' && !escaped;
    if (character !== '\\') escaped = false;
  }
  return stack.reverse().map((character) => character === '{' ? '}' : ']').join('');
}

function parseCandidate(candidate) {
  const value = removeTrailingJsonCommas(candidate.trim());
  try {
    return JSON.parse(value);
  } catch {
    const closers = balancedClosers(value);
    if (closers) {
      try {
        return JSON.parse(`${value}${closers}`);
      } catch {
        // Continue through the other repair strategies.
      }
      for (const suffix of ['"}]', '}]', ']']) {
        try {
          return JSON.parse(`${value}${suffix}`);
        } catch {
          // Try the next bounded repair.
        }
      }
    }
    return null;
  }
}

function candidateSlices(rawText) {
  const cleaned = stripFences(rawText);
  const candidates = [cleaned];
  const firstArray = cleaned.indexOf('[');
  const lastArray = cleaned.lastIndexOf(']');
  if (firstArray >= 0 && lastArray > firstArray) {
    candidates.push(cleaned.slice(firstArray, lastArray + 1));
  }
  const firstObject = cleaned.indexOf('{');
  const lastObject = cleaned.lastIndexOf('}');
  if (firstObject >= 0 && lastObject > firstObject) {
    candidates.push(cleaned.slice(firstObject, lastObject + 1));
  }
  if (firstArray >= 0 && lastArray < firstArray) candidates.push(cleaned.slice(firstArray));
  if (firstObject >= 0 && lastObject < firstObject) candidates.push(cleaned.slice(firstObject));
  return [...new Set(candidates.filter(Boolean))];
}

function unwrapParsed(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return null;
  for (const key of WRAPPER_KEYS) {
    if (Array.isArray(value[key])) return value[key];
  }
  return [value];
}

function normaliseItems(items) {
  return items.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const field = String(item.field || '').trim();
    if (!KNOWN_FIELDS.has(field)) return [];

    const confidenceValue = item.confidence_score == null || item.confidence_score === ''
      ? 0.5
      : Number.parseFloat(item.confidence_score);
    const confidence = Number.isFinite(confidenceValue)
      ? Math.min(1, Math.max(0, confidenceValue))
      : 0.5;
    const rawValue = item.value ?? item.english_value ?? item.arabic_value ?? null;
    if (rawValue == null && confidence < 0.3) return [];
    if (rawValue != null && String(rawValue).trim() === '') return [];

    const sourceLanguage = ['en', 'ar', 'both'].includes(String(item.source_language || '').toLowerCase())
      ? String(item.source_language).toLowerCase()
      : 'en';
    const value = rawValue == null ? '' : String(rawValue).trim();
    const arabicValue = item.arabic_value == null ? null : String(item.arabic_value).trim() || null;
    const englishValue = item.english_value == null
      ? (value || null)
      : String(item.english_value).trim() || null;
    return [{
      field,
      value,
      confidence_score: Number(confidence.toFixed(2)),
      source_text: String(item.source_text || '').trim().slice(0, 500),
      source_language: sourceLanguage,
      arabic_value: arabicValue,
      english_value: englishValue,
      bilingual_mismatch: item.bilingual_mismatch === true || item.bilingual_mismatch === 'true',
      missing: rawValue == null
    }];
  });
}

function normaliseNestedField(item) {
  if (item == null) return null;
  const source = typeof item === 'object' ? item : { value: item };
  const rawValue = source.value ?? source.english_value ?? source.arabic_value;
  if (rawValue == null || String(rawValue).trim() === '') return null;
  const parsedConfidence = source.confidence ?? source.confidence_score;
  const confidenceValue = parsedConfidence == null || parsedConfidence === '' ? 0.5 : Number.parseFloat(parsedConfidence);
  const result = {
    value: String(rawValue).trim(),
    confidence: Number((Number.isFinite(confidenceValue) ? Math.min(1, Math.max(0, confidenceValue)) : 0.5).toFixed(2))
  };
  const sourceText = String(source.source_text || '').trim();
  const language = String(source.source_language || '').trim().toLowerCase();
  if (sourceText) result.source_text = sourceText.slice(0, 500);
  if (DOCUMENT_LANGUAGES.has(language)) result.source_language = language;
  if (source.arabic_value != null && String(source.arabic_value).trim()) result.arabic_value = String(source.arabic_value).trim();
  if (source.english_value != null && String(source.english_value).trim()) result.english_value = String(source.english_value).trim();
  if (source.bilingual_mismatch === true || source.bilingual_mismatch === 'true') result.bilingual_mismatch = true;
  return result;
}

function normaliseLineItems(items) {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item, index) => {
    if (!item || typeof item !== 'object') return [];
    const lineNumber = Number.parseInt(item.line_number, 10);
    if (!Number.isInteger(lineNumber) || lineNumber < 1) return [];
    const line = { line_number: lineNumber };
    for (const [key, value] of Object.entries(item)) {
      if (key === 'line_number') continue;
      const normalised = normaliseNestedField(value);
      if (normalised) line[key] = normalised;
    }
    return Object.keys(line).length > 1 ? [line] : [{ ...line, line_number: lineNumber || index + 1 }];
  });
}

function normaliseComplianceFlags(flags) {
  if (!Array.isArray(flags)) return [];
  return flags.flatMap((flag) => {
    if (!flag || typeof flag !== 'object' || !String(flag.flag_type || '').trim()) return [];
    const severity = String(flag.severity || 'LOW').toUpperCase();
    return [{
      flag_type: String(flag.flag_type).trim(),
      description: String(flag.description || '').trim(),
      severity: FLAG_SEVERITIES.has(severity) ? severity : 'LOW',
      ...(String(flag.source_text || '').trim() ? { source_text: String(flag.source_text).trim().slice(0, 500) } : {})
    }];
  });
}

function v6FieldToLegacy(field, item) {
  const normalised = normaliseNestedField(item);
  if (!normalised || !KNOWN_FIELDS.has(field)) return null;
  return {
    field,
    value: normalised.value,
    confidence_score: normalised.confidence,
    source_text: normalised.source_text || '',
    source_language: normalised.source_language || 'en',
    arabic_value: normalised.arabic_value || null,
    english_value: normalised.english_value || normalised.value,
    bilingual_mismatch: normalised.bilingual_mismatch === true,
    missing: false
  };
}

function normaliseV6Document(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const isV6 = Object.prototype.hasOwnProperty.call(parsed, 'document_type')
    || Object.prototype.hasOwnProperty.call(parsed, 'header')
    || Object.prototype.hasOwnProperty.call(parsed, 'line_items')
    || Object.prototype.hasOwnProperty.call(parsed, 'compliance_flags');
  if (!isV6) return null;

  const documentType = DOCUMENT_TYPES.has(String(parsed.document_type || '').toUpperCase())
    ? String(parsed.document_type).toUpperCase()
    : 'UNKNOWN';
  const languages = [...new Set((Array.isArray(parsed.document_language) ? parsed.document_language : [parsed.document_language])
    .map((language) => String(language || '').toLowerCase())
    .filter((language) => DOCUMENT_LANGUAGES.has(language)))];
  const header = {};
  if (parsed.header && typeof parsed.header === 'object' && !Array.isArray(parsed.header)) {
    for (const [field, value] of Object.entries(parsed.header)) {
      const normalised = normaliseNestedField(value);
      if (normalised) header[field] = normalised;
    }
  }
  const lineItems = normaliseLineItems(parsed.line_items);
  const reportedCount = parsed.line_item_count == null ? null : Number.parseInt(parsed.line_item_count, 10);
  const lineItemCountMismatch = Number.isInteger(reportedCount) && reportedCount !== lineItems.length;
  const fields = [];
  for (const [field, value] of Object.entries(header)) {
    const legacy = v6FieldToLegacy(field, value);
    if (legacy) fields.push(legacy);
  }
  const firstLine = lineItems[0] || {};
  const lineFieldMap = {
    description: 'product_description',
    part_number: 'part_number',
    quantity: 'quantity',
    unit_price: 'unit_value',
    line_total: 'total_value',
    currency: 'currency',
    country_of_origin: 'country_of_origin',
    hs_code: 'part_number'
  };
  for (const [source, target] of Object.entries(lineFieldMap)) {
    if (fields.some((field) => field.field === target)) continue;
    const legacy = v6FieldToLegacy(target, firstLine[source]);
    if (legacy) fields.push(legacy);
  }
  return {
    document: {
      document_type: documentType,
      document_language: languages.length ? languages : ['other'],
      ...(parsed.document_reference ? { document_reference: String(parsed.document_reference) } : {}),
      ...(parsed.document_date ? { document_date: String(parsed.document_date) } : {}),
      header,
      line_items: lineItems,
      line_item_count: lineItems.length,
      ...(lineItemCountMismatch ? { reported_line_item_count: reportedCount, line_item_count_mismatch: true } : {}),
      compliance_flags: normaliseComplianceFlags(parsed.compliance_flags),
      ...(String(parsed.extraction_notes || '').trim() ? { extraction_notes: String(parsed.extraction_notes).trim() } : {})
    },
    fields,
    line_items: lineItems,
    compliance_flags: normaliseComplianceFlags(parsed.compliance_flags),
    line_item_count_mismatch: lineItemCountMismatch,
    document_type: documentType,
    document_language: languages.length ? languages : ['other']
  };
}

// Maps the many key names weak models invent onto our canonical field set.
// Keys are lowercased; nested keys are matched by their leaf name.
const FIELD_ALIASES = {
  invoice_number: ['invoice_number', 'invoice_no', 'invoice_num', 'inv_no', 'invoice'],
  exporter_name: ['exporter_name', 'exporter', 'seller', 'shipper', 'supplier', 'supplier_name', 'seller_name', 'shipper_name'],
  exporter_country: ['exporter_country', 'seller_country', 'shipper_country', 'supplier_country'],
  consignee_name: ['consignee_name', 'consignee', 'buyer', 'buyer_name', 'sold_to', 'importer', 'importer_name'],
  consignee_country: ['consignee_country', 'buyer_country', 'importer_country'],
  end_user_name: ['end_user_name', 'end_user', 'ultimate_consignee', 'enduser', 'end_user_company', 'company'],
  end_user_country: ['end_user_country', 'enduser_country', 'ultimate_consignee_country'],
  product_description: ['product_description', 'description', 'goods_description', 'goods', 'item_description', 'product'],
  part_number: ['part_number', 'part_no', 'partnum', 'pn', 'model', 'model_number', 'sku'],
  quantity: ['quantity', 'qty', 'total_quantity'],
  declared_end_use: ['declared_end_use', 'end_use', 'intended_use', 'use'],
  destination_country: ['destination_country', 'destination', 'country_of_destination', 'dest_country', 'ship_to_country'],
  unit_value: ['unit_value', 'unit_price', 'unit_cost', 'price_per_unit'],
  total_value: ['total_value', 'total', 'grand_total', 'total_amount', 'invoice_total', 'amount', 'total_price'],
  currency: ['currency', 'curr', 'ccy'],
  incoterms: ['incoterms', 'incoterm', 'delivery_terms', 'terms_of_delivery', 'trade_terms'],
  ship_date: ['ship_date', 'shipment_date', 'date_of_shipment', 'delivery_date', 'shipping_date'],
  country_of_origin: ['country_of_origin', 'origin', 'origin_country', 'coo', 'made_in']
};
const ALIAS_LOOKUP = (() => {
  const map = new Map();
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    for (const alias of aliases) map.set(alias, field);
  }
  return map;
})();

function coerceValue(raw) {
  // Returns { value, confidence } from a string, number, or {value, confidence} shape.
  if (raw == null) return null;
  if (typeof raw === 'string' || typeof raw === 'number') {
    const value = String(raw).trim();
    return value ? { value, confidence: 0.75 } : null;
  }
  if (Array.isArray(raw)) {
    // e.g. goods: [{description, part_number, ...}] — handled by caller recursion
    return null;
  }
  if (typeof raw === 'object') {
    const inner = raw.value ?? raw.english_value ?? raw.text ?? raw.name ?? raw.number;
    if (inner != null && typeof inner !== 'object') {
      const value = String(inner).trim();
      if (!value) return null;
      const c = Number.parseFloat(raw.confidence ?? raw.confidence_score);
      return { value, confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.75 };
    }
  }
  return null;
}

// Recursively walk any JSON structure and pull out canonical fields by alias.
function universalExtract(parsed) {
  const found = new Map();
  const confidenceKeyPrefixes = ['confidence_', 'conf_', 'score_'];
  function visit(node, parentKey) {
    if (node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, parentKey);
      return;
    }
    for (const [rawKey, rawVal] of Object.entries(node)) {
      const key = String(rawKey).toLowerCase().replace(/[\s-]+/g, '_');
      if (confidenceKeyPrefixes.some((p) => key.startsWith(p))) continue;
      const field = ALIAS_LOOKUP.get(key);
      if (field && !found.has(field)) {
        const coerced = coerceValue(rawVal);
        if (coerced) {
          // Look for a sibling confidence_<key> value
          const sib = node[`confidence_${rawKey}`] ?? node[`confidence_${key}`];
          const sibConf = Number.parseFloat(sib);
          if (Number.isFinite(sibConf)) coerced.confidence = Math.min(1, Math.max(0, sibConf));
          found.set(field, coerced);
        }
      }
      // Recurse into nested objects/arrays regardless
      if (rawVal && typeof rawVal === 'object') visit(rawVal, key);
    }
  }
  visit(parsed, null);
  const fields = [];
  for (const [field, { value, confidence }] of found) {
    if (!KNOWN_FIELDS.has(field) || !String(value).trim()) continue;
    fields.push({
      field,
      value: String(value).trim(),
      confidence_score: Number(confidence.toFixed(2)),
      source_text: '',
      source_language: /[؀-ۿ]/.test(String(value)) ? 'ar' : 'en',
      arabic_value: null,
      english_value: String(value).trim(),
      bilingual_mismatch: false,
      missing: false
    });
  }
  return fields;
}

function parseExtractionResponse(rawText) {
  const raw = typeof rawText === 'string' ? rawText : JSON.stringify(rawText ?? '');
  const candidates = candidateSlices(raw);
  let parsed = null;
  for (const candidate of candidates) {
    parsed = parseCandidate(candidate);
    if (parsed != null) break;
  }

  const v6 = normaliseV6Document(parsed);
  if (v6) {
    if (!v6.fields.length && !v6.line_items.length) {
      const recovered = universalExtract(parsed);
      if (recovered.length) {
        return { success: true, fields: recovered, document: v6.document, line_items: [], compliance_flags: v6.compliance_flags || [], document_type: v6.document_type, document_language: v6.document_language, line_item_count_mismatch: false, extraction_status: recovered.length < 3 ? 'PARTIAL' : 'SUCCESS' };
      }
      return {
        success: false,
        failure_code: 'AGENT_PARSE_ERROR',
        reason: 'No usable header fields or line items after normalisation',
        raw_text: raw.slice(0, 500),
        document: v6.document
      };
    }
    return {
      success: true,
      ...v6,
      extraction_status: v6.fields.length + v6.line_items.length < 3 ? 'PARTIAL' : 'SUCCESS'
    };
  }

  if (parsed == null) {
    const lineObjects = stripFences(raw)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('{') && line.endsWith('}'))
      .map(parseCandidate)
      .filter(Boolean);
    if (lineObjects.length) parsed = lineObjects;
  }

  let fields = normaliseItems(unwrapParsed(parsed) || []);
  // Fallback: weak models invent arbitrary flat/nested schemas. Recursively
  // map whatever they returned onto our canonical fields by alias.
  if (!fields.length && parsed != null) {
    fields = universalExtract(parsed);
  }
  if (!fields.length) {
    return {
      success: false,
      failure_code: 'AGENT_PARSE_ERROR',
      reason: 'No valid fields after normalisation',
      raw_text: raw.slice(0, 500)
    };
  }
  return {
    success: true,
    fields,
    extraction_status: fields.length < 3 ? 'PARTIAL' : 'SUCCESS'
  };
}

module.exports = { KNOWN_FIELDS, parseExtractionResponse };