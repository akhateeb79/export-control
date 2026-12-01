'use strict';

const { ApiError } = require('../errors');
const { callAIAgent } = require('./aiClient');
const { parseExtractionResponse } = require('./extractionParser');

// ── Local regex-based extractor (AR/EN, no AI dependency) ────────────────────

const FIELD_PATTERNS = {
  // Invoice number: "Invoice No: INV-2026-UAE-0089"
  invoice_number: [
    /(?:invoice\s*no|inv\s*no|invoice\s*number|invoice\s*#|فاتورة\s*رقم|رقم\s*الفاتورة)[.:\s#]*([A-Z0-9][-A-Z0-9/]{2,})/i,
    /\bPO[-\s]?(?:No|Number|#)?[.:\s]*([A-Z0-9][-A-Z0-9/]{2,})/i
  ],
  // Exporter: look for company name after EXPORTER line, not on same line as the label
  exporter_name: [
    /(?:^|\n)[ \t]*(?:exporter|shipper|seller|supplier)[^\n]*\n[ \t]*([A-Z][^\n,]{3,60})/im,
    /(?:supplier\s*name|exporter\s*name|shipper\s*name)[^\w\n]*[:#\s]*([^\n,]{3,60})/i
  ],
  consignee_name: [
    /(?:^|\n)[ \t]*(?:consignee|buyer|sold\s*to)[^\n]*\n[ \t]*([A-Z][^\n,]{3,60})/im,
    /(?:consignee\s*name|buyer\s*name)[^\w\n]*[:#\s]*([^\n,]{3,60})/i
  ],
  end_user_name: [
    /(?:end\s*user\s*(?:name|\/\s*ultimate)|ultimate\s*consignee)[^\n]*\n[^\n]*\n?[ \t]*(?:company|name)?[:\s]*([A-Z][^\n,]{3,60})/im,
    /(?:end\s*user\s*name|end\s*user\s*details)[^\w\n]*[:#\s]*([^\n,]{3,60})/i,
    /\bcompany\s*:\s*([A-Z][^\n,]{3,60})/i
  ],
  destination_country: [
    /(?:destination\s*country|country\s*of\s*destination|بلد\s*الوجهة)[^\w\n]*[:#\s]*([A-Za-z ]{3,40})/i,
    /port\s*of\s*discharge\s*:[^\n]*,\s*([A-Z]{2,3})\b/i,
    /(?:ship\s*to|deliver\s*to)[^\n]*,\s*([A-Za-z ]{3,30})\s*$/im
  ],
  country_of_origin: [
    /country\s*of\s*origin[^\w\n]*[:#\/\s]*([A-Za-z ]{3,40})/i,
    /بلد\s*المنشأ[^\w\n]*[:#\s]*([A-Za-zأ-ي ]{3,40})/
  ],
  exporter_country: [
    /(?:^|\n)[ \t]*(?:FRANCE|GERMANY|UNITED STATES|USA|UK|CHINA|JAPAN|INDIA|TURKEY)\s*$/im
  ],
  consignee_country: [
    /(?:^|\n)[ \t]*(?:UNITED ARAB EMIRATES|UAE|SAUDI ARABIA|KSA|OMAN|QATAR|KUWAIT|BAHRAIN|JORDAN|EGYPT)\s*$/im
  ],
  product_description: [
    /(?:description\s*of\s*goods|goods\s*description|item\s*description|وصف\s*البضاعة)[^\w\n]*[:#\s]*([^\n]{5,120})/i,
    /(?:^|\n)[ \t]*(?:001|001\.)\s+[A-Z0-9-]+\s+([^\n]{10,120})/m
  ],
  part_number: [
    /(?:part\s*(?:no|number|#)|p\/n)[^\w\n]*[:#\s]*([A-Z][A-Z0-9-]{3,})/i,
    /(?:^|\n)\s*(?:001|1)\s+([A-Z][A-Z0-9-]{5,})\s+/m
  ],
  quantity: [
    /(?:total\s*)?(?:quantity|qty|الكمية)[^\w\n]*[:#\s]*(\d[\d,.]*(?:\s*\w{1,5})?)/i
  ],
  unit_value: [
    /(?:unit\s*(?:price|value|cost)|سعر\s*الوحدة)[^\w\n]*[:#\s]*([A-Z]{0,3}\s*[\d,]+(?:\.\d{1,4})?)/i
  ],
  total_value: [
    /(?:total\s*(?:amount|value|price|usd)|grand\s*total|amount\s*due|المجموع|الإجمالي)[^\w\n]*[:#\s]*([A-Z]{0,3}\s*[\d,]+(?:\.\d{1,4})?)/i
  ],
  currency: [
    /\b(USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|OMR|EGP|JOD)\b/,
    /(?:currency|العملة)[^\w\n]*[:#\s]*([A-Z]{3})/i
  ],
  incoterms: [
    /\b(EXW|FCA|CPT|CIP|DAP|DPU|DDP|FAS|FOB|CFR|CIF)\b/
  ],
  ship_date: [
    /(?:ship\s*date|shipment\s*date|date\s*of\s*shipment|delivery\s*date|تاريخ\s*الشحن|تاريخ\s*التسليم)[^\w\n]*[:#\s]*(\d{1,2}\s+[A-Za-z]+\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/i
  ],
  declared_end_use: [
    /(?:end[- ]use|intended\s*use|end\s*use\s*:)[^\w\n]*[:#\s]*([^\n]{5,200})/i,
    /(?:الاستخدام\s*النهائي)[^\w\n]*[:#\s]*([^\n]{5,120})/
  ]
};

const MONTH_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12'
};

function normaliseDate(raw) {
  if (!raw) return raw;
  const s = raw.trim();
  // Already yyyy-MM-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // dd/mm/yyyy or dd-mm-yyyy or dd.mm.yyyy
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  // "30 September 2026" or "30 Sep 2026"
  const textDate = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (textDate) {
    const month = MONTH_MAP[textDate[2].toLowerCase()];
    if (month) return `${textDate[3]}-${month}-${textDate[1].padStart(2, '0')}`;
  }
  // "September 30, 2026"
  const usText = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (usText) {
    const month = MONTH_MAP[usText[1].toLowerCase()];
    if (month) return `${usText[3]}-${month}-${usText[2].padStart(2, '0')}`;
  }
  return s;
}

const COUNTRY_ISO = {
  'united arab emirates': 'AE', 'uae': 'AE', 'الإمارات': 'AE', 'الامارات': 'AE', 'emirates': 'AE',
  'saudi arabia': 'SA', 'kingdom of saudi arabia': 'SA', 'ksa': 'SA', 'المملكة العربية السعودية': 'SA',
  'oman': 'OM', 'sultanate of oman': 'OM', 'عمان': 'OM',
  'qatar': 'QA', 'قطر': 'QA', 'kuwait': 'KW', 'الكويت': 'KW',
  'bahrain': 'BH', 'البحرين': 'BH', 'jordan': 'JO', 'الأردن': 'JO',
  'egypt': 'EG', 'مصر': 'EG', 'iraq': 'IQ', 'العراق': 'IQ',
  'iran': 'IR', 'إيران': 'IR', 'israel': 'IL', 'إسرائيل': 'IL',
  'united states': 'US', 'usa': 'US', 'united states of america': 'US', 'u.s.a.': 'US', 'u.s.': 'US',
  'united kingdom': 'GB', 'uk': 'GB', 'great britain': 'GB', 'england': 'GB',
  'germany': 'DE', 'france': 'FR', 'italy': 'IT', 'spain': 'ES',
  'netherlands': 'NL', 'belgium': 'BE', 'switzerland': 'CH', 'austria': 'AT',
  'china': 'CN', "people's republic of china": 'CN', 'prc': 'CN', 'japan': 'JP',
  'india': 'IN', 'pakistan': 'PK', 'turkey': 'TR', 'turkiye': 'TR',
  'russia': 'RU', 'ukraine': 'UA', 'poland': 'PL', 'sweden': 'SE',
  'norway': 'NO', 'denmark': 'DK', 'singapore': 'SG', 'malaysia': 'MY',
  'indonesia': 'ID', 'south korea': 'KR', 'korea': 'KR', 'australia': 'AU',
  'canada': 'CA', 'brazil': 'BR', 'south africa': 'ZA',
  'libya': 'LY', 'syria': 'SY', 'lebanon': 'LB', 'yemen': 'YE', 'sudan': 'SD',
  'morocco': 'MA', 'algeria': 'DZ', 'tunisia': 'TN', 'nigeria': 'NG', 'kenya': 'KE',
  'ethiopia': 'ET', 'ghana': 'GH', 'tanzania': 'TZ', 'zimbabwe': 'ZW',
  'thailand': 'TH', 'vietnam': 'VN', 'philippines': 'PH', 'taiwan': 'TW',
  'hong kong': 'HK', 'new zealand': 'NZ', 'mexico': 'MX', 'argentina': 'AR',
  'chile': 'CL', 'colombia': 'CO', 'peru': 'PE', 'portugal': 'PT', 'greece': 'GR',
  'finland': 'FI', 'czech republic': 'CZ', 'hungary': 'HU', 'romania': 'RO',
};

function normaliseCountry(raw) {
  if (!raw) return null;
  const s = raw.trim();
  if (/^[A-Z]{2}$/.test(s)) return s;
  return COUNTRY_ISO[s.toLowerCase()] || null;
}

function sanitiseText(text) {
  // Remove invalid surrogate pairs and non-printable chars that break regex
  return String(text)
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/[^\x09\x0A\x0D\x20-퟿-�]/g, ' ');
}

const ARABIC_RE = /[؀-ۿ]/;

function localExtract(rawText) {
  const text = sanitiseText(rawText);
  const fields = [];
  for (const [fieldName, patterns] of Object.entries(FIELD_PATTERNS)) {
    for (const pattern of patterns) {
      try {
        const match = text.match(pattern);
        if (match) {
          let value = (match[1] || match[0]).trim().replace(/\s+/g, ' ');
          if (value.length >= 2) {
            if (fieldName === 'ship_date') value = normaliseDate(value);
            if (fieldName.endsWith('_country')) {
              value = normaliseCountry(value);
              if (!value) break; // skip unresolvable country names
            }
            fields.push({
              field: fieldName,
              value,
              confidence_score: 0.6,
              source_text: match[0].trim().slice(0, 200),
              source_language: ARABIC_RE.test(match[0]) ? 'ar' : 'en'
            });
            break;
          }
        }
      } catch {
        // skip pattern on error
      }
    }
  }
  return fields;
}

const RETRY_PROMPT = `Extract key fields from this document.
Return ONLY a JSON array.
Each item must contain field, value, and confidence_score.
Nothing else.`;

function responseText(rawOutput) {
  return typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput ?? '');
}

async function invokeAgent({ agent, input, config, modelClient, systemPrompt, retry }) {
  if (modelClient) return modelClient({ agent, input, systemPrompt, retry });
  const userPrompt = input?.document_text
    ? `${input.document_text}\n\nOriginal filename: ${input.original_filename || 'document'}\nDocument type hint: ${input.document_type || 'OTHER'}`
    : JSON.stringify(input);
  const docTextLength = String(input?.document_text || '').length;
  // Scale output tokens for long documents; DB value is the minimum floor
  const baseTokens = Math.max(agent.max_tokens || 4000, 4000);
  const maxTokens = docTextLength > 3000 ? Math.max(baseTokens, 8000) : baseTokens;
  const detected_language = input?.detected_language || null;
  return (await callAIAgent({
    systemPrompt,
    userPrompt,
    maxTokens,
    model: agent.model_id,
    timeoutSeconds: Math.max(agent.timeout_seconds || 90, 90),
    agent_type: 'DOCUMENT',
    detected_language,
    config
  })).text;
}

async function extractDocumentFields({ agent, input, config, modelClient }) {
  const attempts = [];
  let aiError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const rawOutput = await invokeAgent({
        agent,
        input,
        config,
        modelClient,
        systemPrompt: attempt === 0 ? agent.system_prompt : RETRY_PROMPT,
        retry: attempt === 1
      });
      const rawText = responseText(rawOutput);
      const parsed = parseExtractionResponse(rawOutput);
      attempts.push({
        attempt: attempt + 1,
        raw_text: rawText.slice(0, 1000),
        success: parsed.success,
        reason: parsed.reason || null
      });
      if (parsed.success) {
        return {
          fields: parsed.fields,
          document: parsed.document || null,
          line_items: parsed.line_items || [],
          compliance_flags: parsed.compliance_flags || [],
          document_type: parsed.document_type || null,
          document_language: parsed.document_language || [],
          line_item_count_mismatch: parsed.line_item_count_mismatch === true,
          extraction_status: parsed.extraction_status,
          retry_used: attempt === 1,
          attempts
        };
      }
    } catch (error) {
      aiError = error;
      attempts.push({ attempt: attempt + 1, success: false, reason: error.message });
      // Only retry on parse failures, not provider errors
      if (error.code && (error.code.startsWith('MODEL_PROVIDER') || error.code === 'MODEL_TIMEOUT')) break;
    }
  }

  // ── Local regex fallback — no AI dependency ──────────────────────────────
  const docText = String(input?.document_text || '');
  if (docText.length >= 10) {
    console.warn('AI extraction failed — falling back to local regex extractor');
    try {
      const fields = localExtract(docText);
      if (fields.length > 0) {
        return {
          fields,
          document: null,
          line_items: [],
          compliance_flags: [],
          document_type: null,
          document_language: ARABIC_RE.test(docText.slice(0, 500)) ? ['ar'] : ['en'],
          line_item_count_mismatch: false,
          extraction_status: 'LOCAL_REGEX',
          retry_used: false,
          attempts
        };
      }
    } catch (regexError) {
      console.warn('Local regex extractor failed:', regexError.message);
    }
  }

  throw new ApiError(502, 'MODEL_OUTPUT_INVALID', {
    message: 'The extraction agent returned no usable fields after retry.',
    attempts
  });
}

module.exports = { extractDocumentFields, RETRY_PROMPT };