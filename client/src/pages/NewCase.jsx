import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, CheckCircle2, AlertOctagon } from 'lucide-react';
import { apiFetch } from '../lib/api';
import CountryCombobox from '../components/CountryCombobox';

function toIsoCountry(name) {
  if (!name) return '';
  if (String(name).length === 2) return String(name).toUpperCase();
  const map = {
    'UNITED ARAB EMIRATES': 'AE', 'UAE': 'AE',
    'SAUDI ARABIA': 'SA', 'KINGDOM OF SAUDI ARABIA': 'SA', 'KSA': 'SA',
    'OMAN': 'OM', 'SULTANATE OF OMAN': 'OM',
    'QATAR': 'QA', 'KUWAIT': 'KW', 'BAHRAIN': 'BH',
    'GERMANY': 'DE', 'FRANCE': 'FR',
    'UNITED STATES': 'US', 'USA': 'US', 'UNITED STATES OF AMERICA': 'US',
    'UNITED KINGDOM': 'GB', 'UK': 'GB', 'GREAT BRITAIN': 'GB',
    'CHINA': 'CN', "PEOPLE'S REPUBLIC OF CHINA": 'CN',
    'JAPAN': 'JP', 'INDIA': 'IN', 'TURKEY': 'TR', 'TURKIYE': 'TR',
    'NETHERLANDS': 'NL', 'ITALY': 'IT', 'SPAIN': 'ES', 'SWITZERLAND': 'CH',
    'SWEDEN': 'SE', 'NORWAY': 'NO', 'DENMARK': 'DK', 'BELGIUM': 'BE',
    'AUSTRIA': 'AT', 'POLAND': 'PL', 'RUSSIA': 'RU', 'UKRAINE': 'UA',
    'ISRAEL': 'IL', 'IRAN': 'IR', 'IRAQ': 'IQ', 'JORDAN': 'JO',
    'EGYPT': 'EG', 'PAKISTAN': 'PK', 'SINGAPORE': 'SG', 'MALAYSIA': 'MY',
    'INDONESIA': 'ID', 'SOUTH KOREA': 'KR', 'KOREA': 'KR',
    'AUSTRALIA': 'AU', 'CANADA': 'CA', 'BRAZIL': 'BR',
    'SOUTH AFRICA': 'ZA', 'NIGERIA': 'NG', 'KENYA': 'KE',
  };
  return map[String(name).toUpperCase()] || name;
}

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ACCEPTED = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const DEFAULT_FIELDS = [
  ['destination_country', 'Destination country'],
  ['invoice_number', 'Invoice number'],
  ['incoterms', 'Incoterms'],
  ['ship_date', 'Planned ship date'],
  ['total_value', 'Declared value'],
  ['currency', 'Currency'],
  ['declared_end_use', 'Declared end use'],
  ['product_description', 'Product description'],
  ['part_number', 'Part number / HS code'],
  ['quantity', 'Quantity + unit']
];

const END_USE_SUGGESTIONS = [
  'Internal research and development',
  'Civilian manufacturing and production',
  'Installation, commissioning, maintenance, or repair',
  'Commercial resale or distribution to the stated end user',
  'Civilian telecommunications infrastructure',
  'Oil and gas exploration or production',
  'Medical diagnosis, treatment, or healthcare delivery',
  'Higher education or non-military scientific research',
  'Government or public-sector civilian use',
  'Data centre, cloud computing, or enterprise IT operations'
];

const EXTRACTION_FAILURE_MESSAGES = {
  DOCUMENT_TEXT_EMPTY: {
    title: 'Scanned document detected',
    message: 'This document appears to be a scanned image. We attempted OCR but could not extract readable text. Try a higher-resolution scan or a PDF with selectable text.'
  },
  DOCUMENT_OCR_FAILED: {
    title: 'Text recognition failed',
    message: 'We could not read the text in this image clearly. For best results, upload a PDF with selectable text or a high-resolution scan at 300 DPI or higher.'
  },
  DOCUMENT_PARSE_FAILED: {
    title: 'Document could not be read',
    message: 'We could not read this Word document. Please save it as a PDF and upload again.'
  },
  DOCUMENT_ENCRYPTED: {
    title: 'Document is password protected',
    message: 'This PDF is encrypted and cannot be read. Remove the password protection and upload it again.'
  },
  AGENT_CONFIG_ERROR: {
    title: 'Extraction service unavailable',
    message: 'The document extraction service is not configured. Please contact your administrator.'
  },
  AGENT_MODEL_ERROR: {
    title: 'Extraction service temporarily unavailable',
    message: 'The extraction service encountered an error. Please try again in a few moments.'
  },
  AGENT_PARSE_ERROR: {
    title: 'Extraction returned unexpected results',
    message: 'The document was read but the results could not be processed. Try again or enter the details manually.'
  },
  DOCUMENT_TOO_LARGE: {
    title: 'Document is too large',
    message: 'This document exceeds the 20MB processing limit.'
  },
  INTAKE_ACCESS_DENIED: {
    title: 'Document intake is not available for this account',
    message: 'Your account does not have permission to upload documents for case intake. Use the manual case form or ask a Compliance Officer to update your access.'
  },
  DOCUMENT_INTAKE_NOT_INCLUDED: {
    title: 'Document intake is not enabled for this workspace',
    message: 'This workspace subscription does not include document extraction. Use the manual case form or ask your Compliance Admin to enable document intake.'
  }
};

function formatSize(value) {
  if (!value) return '0 B';
  if (value < 1024 * 1024) return `${Math.ceil(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function fieldLabel(field) {
  return field.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function confidenceTone(value) {
  const confidence = Number(value || 0);
  return confidence >= 0.85 ? 'high' : confidence >= 0.6 ? 'medium' : 'low';
}

function humanize(value) {
  return String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function nestedValue(item, key) {
  const value = item?.[key];
  return typeof value === 'object' ? value?.value || '' : value || '';
}

function extractedValue(value) {
  return typeof value === 'object' ? value?.value || '' : value || '';
}

function daysFromToday(value) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return Math.floor((Date.now() - date.getTime()) / 86400000);
}

function StepIndicator({ step }) {
  const STEPS = [
    { n: 1, label: 'Upload Documents', desc: 'PDF · JPG · PNG · DOCX' },
    { n: 2, label: 'Review Extraction', desc: 'Verify AI-extracted fields' },
    { n: 3, label: 'Screening Launched', desc: '9-agent pipeline starts' },
  ];
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0, padding: '20px 24px 0' }} aria-label="Case intake progress">
      {STEPS.map(({ n, label, desc }) => {
        const isActive   = n === step;
        const isComplete = n < step;
        const isFuture   = n > step;
        return (
          <div key={n} style={{ display: 'flex', alignItems: 'center', flex: n < STEPS.length ? 1 : '0 0 auto' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <div style={{
                width: 32, height: 32, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 700, fontFamily: 'var(--cd-font-mono)',
                background: isComplete ? '#34D399' : isActive ? 'var(--cd-accent-primary)' : 'transparent',
                border: `2px solid ${isComplete ? '#34D399' : isActive ? 'var(--cd-accent-primary)' : 'var(--cd-border-default)'}`,
                color: isFuture ? 'var(--cd-text-muted)' : '#fff',
                transition: 'all 0.2s',
              }}>
                {isComplete ? '✓' : n}
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 11, fontWeight: isActive ? 700 : 500, color: isFuture ? 'var(--cd-text-muted)' : isActive ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)', whiteSpace: 'nowrap' }}>{label}</div>
                <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', whiteSpace: 'nowrap' }}>{desc}</div>
              </div>
            </div>
            {n < STEPS.length && (
              <div style={{ flex: 1, height: 2, margin: '0 8px', marginBottom: 28, background: isComplete ? '#34D399' : 'var(--cd-border-default)', transition: 'background 0.3s' }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function DocumentIcon() {
  return <span className="intake-document-icon" aria-hidden="true">↥</span>;
}

function PartyPicker({ party, onChange }) {
  const [query, setQuery] = useState(party.name || '');
  const [results, setResults] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setQuery(party.name || '');
  }, [party.name]);

  useEffect(() => {
    if (!query.trim() || query.trim() === party.name?.trim()) {
      setResults([]);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      apiFetch(`/api/v1/parties?q=${encodeURIComponent(query)}&limit=8`)
        .then((result) => { setResults(result.parties || []); setError(''); })
        .catch((requestError) => setError(requestError.message));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, party.name]);

  function changeName(value) {
    setQuery(value);
    onChange({ ...party, name: value, registry_party_id: null });
  }

  return (
    <div className="intake-party-search">
      <div className="intake-party-input-row">
        <input className="field" value={query} onChange={(event) => changeName(event.target.value)} placeholder="Search English or Arabic name" />
        <span className={`source-language-badge source-language-${party.source_language || 'en'}`}>{String(party.source_language || 'en').toUpperCase()}</span>
      </div>
      {party.arabic_name && <p className="party-arabic-name mt-2" dir="rtl">{party.arabic_name}</p>}
      {party.bilingual_mismatch && <span className="mismatch-badge mt-2">Mismatch</span>}
      {results.length > 0 && (
        <div className="intake-party-results">
          {results.map((result) => (
            <button type="button" key={result.id} onClick={() => {
              setQuery(result.legal_name);
              setResults([]);
              onChange({ ...party, name: result.legal_name, arabic_name: result.arabic_name || '', registry_party_id: result.id });
            }}>
              <span><strong>{result.legal_name}</strong>{result.arabic_name && <small dir="rtl">{result.arabic_name}</small>}</span>
              <span>{result.country_code || '—'}</span>
            </button>
          ))}
        </div>
      )}
      {!results.length && query.trim() && !party.registry_party_id && <p className="intake-party-hint">No registry match — this party will be created from the document when submitted.</p>}
      {error && <p className="intake-party-hint">{error}</p>}
    </div>
  );
}

function EditableField({ item, label, type = 'text', onChange, input }) {
  const confidence = Number(item.confidence_score || 0);
  const tone = confidenceTone(confidence);
  return (
    <div className={`intake-field-card ${confidence < 0.6 ? 'low-confidence' : ''} ${item.missing ? 'missing-field' : ''}`}>
      <div className="intake-field-heading">
        <label className="field-label">{label}
          {type === 'textarea'
            ? input || <textarea className="field" rows={3} value={item.value || ''} onChange={(event) => onChange(event.target.value)} />
            : input || <input className="field" type={type} value={item.value || ''} onChange={(event) => onChange(event.target.value)} />}
        </label>
        <div className="intake-field-meta">
          <span className={`source-language-badge source-language-${item.source_language || 'en'}`}>{String(item.source_language || 'en').toUpperCase()}</span>
          {item.bilingual_mismatch && <span className="mismatch-badge">Mismatch</span>}
        </div>
      </div>
      <div className="confidence-row">
        <div className="confidence-bar-wrap">
          <div className="confidence-bar">
            <div className={`confidence-fill ${tone}`} style={{ width: `${Math.max(3, confidence * 100)}%` }} />
          </div>
          <span className="confidence-pct" style={{ color: tone === 'high' ? 'var(--cd-status-approved-text)' : tone === 'medium' ? 'var(--cd-status-pending-text)' : 'var(--cd-status-blocked-text)' }}>
            {confidence < 0.01 ? '—' : `${Math.round(confidence * 100)}%`}
          </span>
        </div>
        {confidence < 0.6 && confidence > 0 && <span className="confidence-label confidence-low">Please verify — low confidence</span>}
      </div>
      {item.bilingual_mismatch && <div className="bilingual-comparison"><div><span>English</span><strong>{item.english_value || '—'}</strong></div><div dir="rtl"><span>Arabic</span><strong>{item.arabic_value || '—'}</strong></div></div>}
      {item.source_text && <details><summary>Source text</summary><p>{item.source_text}</p></details>}
    </div>
  );
}

function EndUseSuggestions({ value, onChange }) {
  function chooseSuggestion(suggestion) {
    const current = value.trim();
    if (!current) return onChange(suggestion);
    if (current.toLowerCase().includes(suggestion.toLowerCase())) return;
    onChange(`${current}; ${suggestion}`);
  }

  return (
    <div className="end-use-suggestions">
      <div className="end-use-suggestions-heading"><strong>Professional wording suggestions</strong><span>Select one or combine several, then edit the text to match the transaction.</span></div>
      <div className="suggestion-chip-list">
        {END_USE_SUGGESTIONS.map((suggestion) => <button type="button" className="suggestion-chip" key={suggestion} onClick={() => chooseSuggestion(suggestion)}>{suggestion}</button>)}
      </div>
    </div>
  );
}

const DOCUMENT_CHECKLIST = [
  { icon: '📄', name: 'Commercial invoice', label: 'REQUIRED', description: 'The original invoice showing goods, value, buyer and seller.', required: true },
  { icon: '🚢', name: 'Bill of lading or Air waybill', label: 'REQUIRED', description: 'Shipping document confirming carrier, route and consignee.', required: true },
  { icon: '📋', name: 'Product brochure or catalog', label: 'IF APPLICABLE', description: 'Manufacturer spec sheet confirming technical parameters.', required: false },
  { icon: '📝', name: 'End user certificate (EUC)', label: 'IF APPLICABLE', description: 'Signed declaration of the intended end use and end user.', required: false }
];

function mergeFields(base, next) {
  const byField = new Map((base || []).map((item) => [item.field, item]));
  for (const item of (next || [])) {
    const existing = byField.get(item.field);
    if (!existing || Number(item.confidence_score || 0) > Number(existing.confidence_score || 0)) {
      byField.set(item.field, item);
    }
  }
  return [...byField.values()];
}

/* ─── Declaration gate ──────────────────────────────────────
   Presents blocking compliance declarations one at a time in a clear,
   background-coloured card. The officer records each one and advances to
   the next with "Approve & Continue"; a green summary shows when all are done. */
const DECLARATION_PALETTE = {
  danger:  { bg: 'var(--cd-status-blocked-bg)', border: 'var(--cd-status-blocked-border)', fg: 'var(--cd-status-blocked-text)', accent: '#F87171' },
  warning: { bg: 'var(--cd-status-pending-bg)', border: 'var(--cd-status-pending-border)', fg: 'var(--cd-status-pending-text)', accent: '#FBBF24' },
};

function DeclarationGate({ declarations, acknowledgements, setAcknowledgements }) {
  const active = (declarations || []).filter(Boolean);
  const isDone = (d) => d.type === 'checkbox'
    ? Boolean(acknowledgements[d.field])
    : Boolean(String(acknowledgements[d.field] || '').trim());

  const current = active.find((d) => !isDone(d));
  const [draft, setDraft] = useState('');
  const [checked, setChecked] = useState(false);
  useEffect(() => { setDraft(''); setChecked(false); }, [current?.field]);

  if (active.length === 0) return null;

  const doneCount = active.filter(isDone).length;
  const total = active.length;
  const currentIndex = current ? active.indexOf(current) : total;
  const remainingAfter = total - doneCount - 1;
  const valid = current ? (current.type === 'checkbox' ? checked : draft.trim().length > 0) : true;
  const palette = DECLARATION_PALETTE[current?.severity] || DECLARATION_PALETTE.warning;

  function approve() {
    if (!current || !valid) return;
    setAcknowledgements((c) => ({ ...c, [current.field]: current.type === 'checkbox' ? true : draft.trim() }));
  }

  return (
    <div style={{ marginBottom: 16, border: '1px solid var(--cd-border-default)', borderRadius: 'var(--cd-radius-lg, 12px)', background: 'var(--cd-bg-surface)', overflow: 'hidden' }}>
      {/* Header + progress */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: '1px solid var(--cd-border-subtle)', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
          Compliance Declarations
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', gap: 5 }}>
            {active.map((d, i) => {
              const done = isDone(d);
              const isCurrent = d === current;
              return <span key={d.field} title={d.title} style={{ width: 9, height: 9, borderRadius: '50%', background: done ? '#34D399' : isCurrent ? (DECLARATION_PALETTE[d.severity] || DECLARATION_PALETTE.warning).accent : 'var(--cd-border-default)', boxShadow: isCurrent ? `0 0 0 3px ${(DECLARATION_PALETTE[d.severity] || DECLARATION_PALETTE.warning).accent}33` : 'none' }} />;
            })}
          </div>
          <span style={{ fontSize: 11, color: 'var(--cd-text-secondary)', fontFamily: 'var(--cd-font-mono)' }}>
            <b style={{ color: doneCount === total ? '#34D399' : 'var(--cd-text-primary)' }}>{doneCount}</b> / {total} recorded
          </span>
        </div>
      </div>

      {current ? (
        <div style={{ padding: 16 }}>
          <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
            Declaration {currentIndex + 1} of {total}
          </div>
          <div style={{ padding: 14, borderRadius: 'var(--cd-radius-md, 8px)', background: palette.bg, border: `1px solid ${palette.border}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700, color: palette.fg, marginBottom: 6 }}>
              <span>⚠</span><span>{current.title}</span>
            </div>
            <p style={{ fontSize: 12, color: 'var(--cd-text-secondary)', lineHeight: 1.6, margin: '0 0 12px' }}>{current.body}</p>

            {current.type === 'checkbox' ? (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', borderRadius: 'var(--cd-radius-md, 8px)', background: 'var(--cd-bg-surface)', border: `1px solid ${checked ? palette.accent : 'var(--cd-border-default)'}`, cursor: 'pointer', fontSize: 13, color: 'var(--cd-text-primary)', lineHeight: 1.5 }}>
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} style={{ accentColor: palette.accent, marginTop: 2, flexShrink: 0, width: 16, height: 16 }} />
                <span>{current.confirmLabel}</span>
              </label>
            ) : (
              <label style={{ display: 'block' }}>
                <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--cd-text-secondary)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{current.fieldLabel} *</span>
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={current.placeholder}
                  autoFocus
                  style={{ width: '100%', minHeight: 80, padding: '10px 12px', borderRadius: 'var(--cd-radius-md, 8px)', background: 'var(--cd-bg-surface)', border: `1px solid ${draft.trim() ? palette.accent : 'var(--cd-border-default)'}`, color: 'var(--cd-text-primary)', fontSize: 13, lineHeight: 1.5, resize: 'vertical', boxSizing: 'border-box', fontFamily: 'var(--cd-font-sans)' }}
                />
              </label>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <button type="button" onClick={approve} disabled={!valid}
                style={{ padding: '9px 18px', borderRadius: 'var(--cd-radius-md, 8px)', border: `1px solid ${valid ? palette.accent : 'var(--cd-border-default)'}`, background: valid ? palette.accent : 'var(--cd-bg-surface-raised)', color: valid ? '#1a1a2e' : 'var(--cd-text-muted)', fontWeight: 700, fontSize: 12, cursor: valid ? 'pointer' : 'not-allowed' }}>
                {remainingAfter > 0 ? `Approve & Continue → (${remainingAfter} left)` : 'Approve Declaration'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px', fontSize: 13, color: 'var(--cd-status-approved-text, #34D399)' }}>
          <span>✓</span><span>All {total} compliance declaration{total > 1 ? 's' : ''} recorded. You may launch screening.</span>
        </div>
      )}
    </div>
  );
}

export default function NewCase() {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [files, setFiles] = useState([]);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploadState, setUploadState] = useState({
    busy: false,
    phase: '',
    error: '',
    extractionFailed: false,
    failureCode: null,
    failureReason: ''
  });
  const [intake, setIntake] = useState(null);
  const [fields, setFields] = useState([]);
  const [documentInfo, setDocumentInfo] = useState({ type: '', languages: [], flags: [], header: {} });
  const [lineItems, setLineItems] = useState([]);
  const [complianceFlagsReviewed, setComplianceFlagsReviewed] = useState(false);
  const [caseRef, setCaseRef] = useState('');
  const [parties, setParties] = useState([]);
  const [partyRoles, setPartyRoles] = useState({});
  const [acknowledgements, setAcknowledgements] = useState({
    exporter: false,
    duplicateDocumentReason: '',
    duplicateInvoiceReason: '',
    shipDate: false,
    endUse: false
  });
  const [submitState, setSubmitState] = useState({ busy: false, error: '' });
  const [submitted, setSubmitted] = useState(null);
  const [progress, setProgress] = useState(null);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  useEffect(() => {
    if (step !== 3 || !submitted?.case_id) return undefined;
    let active = true;
    let timer;
    async function poll() {
      try {
        const result = await apiFetch(`/api/v1/cases/${submitted.case_id}/progress`);
        if (!active) return;
        setProgress(result);
        if (!result.recommendation_ready && !result.blocked) timer = window.setTimeout(poll, 5000);
      } catch {
        if (active) timer = window.setTimeout(poll, 5000);
      }
    }
    poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [step, submitted?.case_id]);

  const values = useMemo(() => Object.fromEntries(fields.map((item) => [item.field, item.value || ''])), [fields]);
  const duplicateDocument = intake?.validation?.duplicate_document;
  const duplicateInvoice = intake?.validation?.duplicate_invoice;
  const exporterMismatch = intake?.validation && intake.validation.exporter_name_match === false;
  const shipDateAge = daysFromToday(values.ship_date);
  const shipDateWarning = shipDateAge != null && (shipDateAge > 90 || shipDateAge < -365);
  const requiresComplianceFlagReview = documentInfo.flags.some((flag) => ['HIGH', 'CRITICAL'].includes(String(flag.severity || '').toUpperCase()));
  const documentSpecificHeader = Object.entries(documentInfo.header || {}).filter(([field]) => !DEFAULT_FIELDS.some(([knownField]) => knownField === field) && !['document_type', 'document_language'].includes(field));
  const requiredFieldsPresent = Boolean(values.destination_country && values.declared_end_use && parties.length && parties.every((party) => party.name?.trim()));
  const canSubmit = requiredFieldsPresent
    && acknowledgements.endUse
    && (!exporterMismatch || acknowledgements.exporter)
    && (!duplicateDocument || acknowledgements.duplicateDocumentReason.trim())
    && (!duplicateInvoice || acknowledgements.duplicateInvoiceReason.trim())
    && (!shipDateWarning || acknowledgements.shipDate)
    && (!requiresComplianceFlagReview || complianceFlagsReviewed)
    && !submitState.busy;

  function setField(field, nextValue) {
    setFields((current) => current.map((item) => item.field === field ? { ...item, value: nextValue } : item));
  }

  function initialiseReview(result, selectedFile) {
    const extracted = Array.isArray(result.extracted_fields) ? result.extracted_fields : [];
    const byName = new Map(extracted.map((item) => [item.field, item]));
    const nextFields = extracted.length
      ? [
        ...DEFAULT_FIELDS.map(([field]) => byName.get(field) || {
          field,
          value: '',
          confidence_score: 0,
          source_language: 'en',
          source_text: '',
          missing: true
        }),
        ...extracted.filter((item) => !DEFAULT_FIELDS.some(([field]) => field === item.field))
      ]
      : DEFAULT_FIELDS.map(([field]) => ({ field, value: '', confidence_score: 0, source_language: 'en', source_text: '' }));
    const nextParties = [
      ['exporter_name', 'EXPORTER'],
      ['consignee_name', 'CONSIGNEE'],
      ['end_user_name', 'END_USER']
    ].filter(([field]) => byName.has(field) || extracted.length === 0).map(([field, role]) => {
      const item = byName.get(field) || {};
      return {
        key: field,
        role,
        name: item.english_value || item.value || '',
        arabic_name: item.arabic_value || '',
        source_language: item.source_language || 'en',
        bilingual_mismatch: item.bilingual_mismatch === true,
        registry_party_id: null
      };
    });
    setIntake(result);
    setFile(selectedFile);
    setCaseRef(result.case_ref || '');
    setFields(nextFields);
    setDocumentInfo({
      type: result.document_type || '',
      languages: Array.isArray(result.document_language) ? result.document_language : [],
      flags: Array.isArray(result.compliance_flags) ? result.compliance_flags : [],
      header: result.document?.header && typeof result.document.header === 'object' ? result.document.header : {}
    });
    setLineItems(Array.isArray(result.line_items) ? result.line_items : []);
    setComplianceFlagsReviewed(false);
    setParties(nextParties);
    setPartyRoles(Object.fromEntries(nextParties.map((party) => [party.key, party.role])));
    setAcknowledgements({ exporter: false, duplicateDocumentReason: '', duplicateInvoiceReason: '', shipDate: false, endUse: false });
    setStep(2);
  }

  async function processFiles(selectedFiles) {
    if (!selectedFiles || selectedFiles.length === 0) return;
    const fileArray = [...selectedFiles];
    const primary = fileArray[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(primary.type.startsWith('image/') ? URL.createObjectURL(primary) : '');

    let mergedResult = null;

    for (let i = 0; i < fileArray.length; i++) {
      const f = fileArray[i];
      const label = fileArray.length > 1 ? `File ${i + 1} of ${fileArray.length}: ${f.name}` : 'Reading document…';
      setUploadState({ busy: true, phase: label, error: '', extractionFailed: false, failureCode: null, failureReason: '' });

      if (f.size > MAX_FILE_SIZE) {
        setUploadState({ busy: false, phase: '', error: `${f.name} exceeds the 20MB processing limit.`, extractionFailed: true, failureCode: 'DOCUMENT_TOO_LARGE', failureReason: '' });
        setFile(f);
        return;
      }
      if (f.type && !ACCEPTED.includes(f.type)) {
        setUploadState({ busy: false, phase: '', error: 'Supported formats are PDF, JPG, PNG, and DOCX.', extractionFailed: true, failureCode: 'DOCUMENT_PARSE_FAILED', failureReason: '' });
        return;
      }

      const body = new FormData();
      body.append('file', f);
      try {
        const result = await apiFetch('/api/v1/cases/intake-document', { method: 'POST', body });
        if (result.extraction_status === 'FAILED') {
          if (fileArray.length === 1) {
            setUploadState({ busy: false, phase: '', error: result.failure_reason || 'The document could not be processed.', extractionFailed: true, failureCode: result.failure_code || 'AGENT_MODEL_ERROR', failureReason: result.failure_reason || '' });
            setFile(f);
            setIntake(result);
            return;
          }
          continue;
        }
        if (!mergedResult) {
          mergedResult = result;
        } else {
          mergedResult = {
            ...mergedResult,
            extracted_fields: mergeFields(mergedResult.extracted_fields, result.extracted_fields),
            compliance_flags: [...(mergedResult.compliance_flags || []), ...(result.compliance_flags || [])],
            line_items: mergedResult.line_items?.length ? mergedResult.line_items : (result.line_items || [])
          };
        }
      } catch (error) {
        if (fileArray.length === 1) {
          const responseCode = error.body?.error?.code;
          const failureCode = responseCode === 'DOCUMENT_TOO_LARGE' ? 'DOCUMENT_TOO_LARGE'
            : ['PERMISSION_DENIED'].includes(responseCode) ? 'INTAKE_ACCESS_DENIED'
            : ['ENTITLEMENT_DENIED', 'SUBSCRIPTION_SUSPENDED'].includes(responseCode) ? 'DOCUMENT_INTAKE_NOT_INCLUDED'
            : responseCode || 'AGENT_MODEL_ERROR';
          setFile(f);
          setUploadState({ busy: false, phase: '', error: error.body?.error?.message || error.body?.error?.code || error.message, extractionFailed: true, failureCode, failureReason: error.body?.error?.message || error.message });
          return;
        }
      }
    }

    if (!mergedResult) {
      setUploadState({ busy: false, phase: '', error: 'None of the uploaded documents could be processed.', extractionFailed: true, failureCode: 'AGENT_MODEL_ERROR', failureReason: '' });
      return;
    }

    setUploadState({ busy: false, phase: '', error: '', extractionFailed: false, failureCode: null, failureReason: '' });
    setFiles(fileArray);
    initialiseReview(mergedResult, primary);
  }

  function chooseFile(event) {
    processFiles(event.target.files);
    event.target.value = '';
  }

  function updateParty(key, nextParty) {
    setParties((current) => current.map((party) => party.key === key ? nextParty : party));
  }

  function updateLineItem(lineNumber, key, nextValue) {
    setLineItems((current) => current.map((item) => {
      if (Number(item.line_number) !== Number(lineNumber)) return item;
      const existing = item[key];
      return {
        ...item,
        [key]: typeof existing === 'object'
          ? { ...existing, value: nextValue }
          : { value: nextValue, confidence: 0.5 }
      };
    }));
  }

  async function submitIntake(event) {
    event.preventDefault();
    setSubmitState({ busy: true, error: '' });
    const rawDate = values.ship_date;
    const isoDate = (() => {
      if (!rawDate) return rawDate;
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return rawDate;
      // "30 September 2026" or "September 30, 2026"
      const months = { january:'01',february:'02',march:'03',april:'04',may:'05',june:'06',july:'07',august:'08',september:'09',october:'10',november:'11',december:'12',jan:'01',feb:'02',mar:'03',apr:'04',jun:'06',jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12' };
      const dmy = rawDate.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
      if (dmy && months[dmy[2].toLowerCase()]) return `${dmy[3]}-${months[dmy[2].toLowerCase()]}-${dmy[1].padStart(2,'0')}`;
      const mdy = rawDate.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
      if (mdy && months[mdy[1].toLowerCase()]) return `${mdy[3]}-${months[mdy[1].toLowerCase()]}-${mdy[2].padStart(2,'0')}`;
      const p = new Date(rawDate);
      return p && !isNaN(p) ? p.toISOString().slice(0, 10) : rawDate;
    })();
    const confirmedFields = { ...values, destination_country: toIsoCountry(values.destination_country), case_ref: caseRef, ship_date: isoDate };
    const flatLineItems = (lineItems || []).map((item) => ({
      line_number: item.line_number,
      part_number: item.part_number?.value ?? item.part_number ?? '',
      description: item.description?.value ?? item.description ?? '',
      quantity: item.quantity?.value ?? item.quantity ?? '',
      unit: item.unit?.value ?? item.unit ?? '',
      unit_price: item.unit_price?.value ?? item.unit_price ?? '',
      line_total: item.line_total?.value ?? item.line_total ?? '',
      currency: item.currency?.value ?? item.currency ?? '',
      country_of_origin: item.country_of_origin?.value ?? item.country_of_origin ?? '',
      hs_code: item.hs_code?.value ?? item.hs_code ?? '',
    }));
    try {
      const result = await apiFetch(`/api/v1/cases/${intake.case_id}/confirm-intake`, {
        method: 'POST',
        body: JSON.stringify({
          confirmed_fields: confirmedFields,
          parties: parties.map((party) => ({
            name: party.name,
            arabic_name: party.arabic_name || null,
            role: partyRoles[party.key] || party.role,
            registry_party_id: party.registry_party_id || null
          })),
          end_use_confirmed: acknowledgements.endUse,
          validation_overrides: {
            exporter_mismatch_acknowledged: acknowledgements.exporter,
            duplicate_document_reason: acknowledgements.duplicateDocumentReason || null,
            duplicate_invoice_reason: acknowledgements.duplicateInvoiceReason || null,
            ship_date_confirmed: acknowledgements.shipDate
            },
          line_items: flatLineItems,
          compliance_flags_reviewed: complianceFlagsReviewed
        })
      });
      setSubmitted(result);
      setStep(3);
      setSubmitState({ busy: false, error: '' });
    } catch (error) {
      const errBody = error.body?.error || {};
      console.error('CONFIRM-INTAKE ERROR:', JSON.stringify(error.body, null, 2));
      const fieldList = Array.isArray(errBody.fields) ? ` (fields: ${errBody.fields.join(', ')})` : '';
      setSubmitState({ busy: false, error: (errBody.message || errBody.code || error.message || 'Submission failed') + fieldList });
    }
  }

  function renderField(field, label, type = 'text') {
    const item = fields.find((entry) => entry.field === field);
    if (!item) return null;
    const onChange = (nextValue) => setField(field, nextValue);
    const input = field === 'destination_country'
      ? <CountryCombobox value={item.value || ''} onChange={onChange} required />
      : null;
    return <EditableField item={item} label={label} type={type} onChange={onChange} input={input} />;
  }

  return (
    <div className="intake-page" style={{ background: 'var(--cd-bg-page)', minHeight: '100vh' }}>
      <div style={{ background: 'var(--cd-bg-surface)', borderBottom: '1px solid var(--cd-border-default)', paddingBottom: 16 }}>
        <div style={{ padding: '14px 24px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>New Compliance Case</h1>
            <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '2px 0 0' }}>Upload shipping documents to start the 9-agent screening pipeline</p>
          </div>
          <span style={{ fontSize: 10, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-text-muted)', padding: '3px 10px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)' }}>
            §18 AWG / BAFA ICP Criterion 04
          </span>
        </div>
        <StepIndicator step={step} />
      </div>
      {step === 1 && uploadState.busy && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 200,
          background: 'rgba(7,11,23,0.88)', backdropFilter: 'blur(6px)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 24,
        }}>
          <div style={{
            width: 64, height: 64, borderRadius: '50%',
            border: '3px solid var(--cd-border-default)',
            borderTopColor: 'var(--cd-accent-primary)',
            animation: 'spin 0.9s linear infinite',
          }} />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--cd-text-primary)', marginBottom: 6 }}>
              {uploadState.phase || 'Processing document…'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--cd-text-muted)' }}>
              AI extraction in progress — please wait
            </div>
          </div>
          <div style={{ width: 280, height: 3, background: 'var(--cd-border-default)', borderRadius: 2, overflow: 'hidden' }}>
            <div style={{
              height: '100%', background: 'var(--cd-accent-primary)', borderRadius: 2,
              animation: 'progress-indeterminate 1.5s ease-in-out infinite',
            }} />
          </div>
        </div>
      )}

      {step === 1 && (
        <section className="intake-upload-screen">
          <div className="intake-heading">
            <p className="eyebrow">Case intake / document first</p>
            <h1>Start with the commercial document</h1>
            <p>Upload the document and we’ll extract the transaction details for your review.</p>
          </div>
          <div
            className={`intake-dropzone ${dragging ? "dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); processFiles(event.dataTransfer.files); }}
          >
            <DocumentIcon />
            <h2>Upload your commercial documents</h2>
            <p>We’ll extract the case details automatically</p>
            <span className="intake-supported">PDF · JPG · PNG · DOCX · max 20MB per file</span>
            <div className="intake-browse-row">
              <button type="button" className="button-secondary intake-browse" onClick={() => inputRef.current?.click()}>Browse files</button>
              <button type="button" className="button-primary intake-browse" onClick={() => inputRef.current?.click()}>Upload all documents</button>
            </div>
            <input ref={inputRef} className="sr-only" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.docx,application/pdf,image/jpeg,image/png,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={chooseFile} />
            <span className="intake-drop-hint">or drag and drop here · you can select multiple files at once</span>
          </div>

          <div className="intake-document-checklist">
            <p className="intake-checklist-hint">You can upload multiple documents — upload all available documents for the best extraction accuracy.</p>
            <div className="intake-checklist-grid">
              {DOCUMENT_CHECKLIST.map((doc) => (
                <div key={doc.name} className={"intake-checklist-item " + (doc.required ? "required" : "optional")}>
                  <span className="intake-checklist-icon">{doc.icon}</span>
                  <div className="intake-checklist-body">
                    <div className="intake-checklist-heading">
                      <strong>{doc.name}</strong>
                      <span className={"intake-checklist-badge " + (doc.required ? "badge-required" : "badge-optional")}>{doc.label}</span>
                    </div>
                    <p>{doc.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {uploadState.busy && <div className="intake-progress"><span className="intake-spinner" /><strong>{uploadState.phase}</strong><div className="intake-progress-bar"><span /></div><small>AI extraction may take a moment — processing each document in turn.</small></div>}
          {uploadState.error && (() => {
            const details = EXTRACTION_FAILURE_MESSAGES[uploadState.failureCode] || {
              title: 'Document extraction failed',
              message: uploadState.error
            };
            const canRetry = Boolean(file) && !['DOCUMENT_TEXT_EMPTY', 'DOCUMENT_PARSE_FAILED', 'DOCUMENT_ENCRYPTED', 'DOCUMENT_TOO_LARGE', 'INTAKE_ACCESS_DENIED', 'DOCUMENT_INTAKE_NOT_INCLUDED'].includes(uploadState.failureCode);
            return (
              <div className="callout callout-warning intake-upload-error">
                <span className="intake-error-icon" aria-hidden="true">!</span>
                <strong>{details.title}</strong>
                <span>{details.message}</span>
                <small>Error code: {uploadState.failureCode || 'DOCUMENT_EXTRACTION_FAILED'} — If this problem persists, contact support.</small>
                <div>
                  {canRetry && <button type="button" className="button-primary" onClick={() => processFiles([file])}>Try again</button>}
                  <button type="button" className="button-secondary" onClick={() => navigate('/cases/new/manual')}>Enter details manually</button>
                  {!canRetry && <button type="button" className="button-secondary" onClick={() => { setUploadState({ busy: false, phase: '', error: '', extractionFailed: false, failureCode: null, failureReason: '' }); setFile(null); }}>Try a different file</button>}
                </div>
              </div>
            );
          })()}
          <div className="intake-or"><span>or</span></div>
          <Link className="intake-manual-link" to="/cases/new/manual">Enter details manually <span>→</span></Link>
        </section>
      )}

      {step === 2 && (
        <form className="intake-review-layout" onSubmit={submitIntake}>

          {/* Gemini STAGE 2/3 sub-header */}
          <div style={{ gridColumn: '1 / -1', background: 'var(--cd-bg-surface)', borderBottom: '1px solid var(--cd-border-default)', padding: '12px 0 12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, background: 'var(--cd-accent-subtle)', color: 'var(--cd-accent-primary)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700 }}>STAGE 2 / 3</span>
                <h1 style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.01em' }}>Case Intake Wizard — Step 2: Review Extraction</h1>
              </div>
              <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Review OCR-extracted fields with confidence scores. Verify line items prior to 9-agent execution.</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--cd-font-mono)', fontSize: 11, flexShrink: 0 }}>
              <span style={{ color: '#34D399', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>✓ Uploaded</span>
              <span style={{ color: 'var(--cd-border-default)' }}>——</span>
              <span style={{ color: 'var(--cd-accent-primary)', fontWeight: 700 }}>2 Review</span>
              <span style={{ color: 'var(--cd-border-default)' }}>——</span>
              <span style={{ color: 'var(--cd-text-muted)' }}>3 Screening</span>
            </div>
          </div>

          <div className="intake-review-main">
            <div className="intake-heading intake-heading-left" style={{ display: 'none' }}>
              <p className="eyebrow">Step 2 / review</p>
              <h1>Review extracted details</h1>
              <p>Review each field carefully. You are responsible for the accuracy of this submission.</p>
            </div>
            {intake?.extraction_status === 'PARTIAL' && <div className="callout callout-warning"><strong>Partial extraction — only {intake.extraction_field_count || 0} fields were found.</strong><span>Please complete the missing fields below before submitting.</span></div>}
            {intake?.extraction_error && <div className="callout callout-warning"><strong>Manual review required</strong><span>Extraction did not produce usable fields. Complete the required details below before submitting.</span></div>}
            {documentInfo.type && <div className={`document-type-banner ${documentInfo.type === 'UNKNOWN' ? 'unknown' : ''}`}><strong>Document type detected: {documentInfo.type}</strong>{documentInfo.languages.length > 0 && <span>Languages detected: {documentInfo.languages.map((language) => language.toUpperCase()).join(', ')}</span>}{documentInfo.type === 'UNKNOWN' && <span>Please verify all fields manually.</span>}</div>}
            {documentInfo.flags.length > 0 && <div className={`compliance-flags-panel ${requiresComplianceFlagReview ? 'requires-review' : ''}`}><div><strong>⚠ Compliance flags detected — review before submitting</strong><span>These are decision-support indicators and must be verified against the source document.</span></div><div className="compliance-flag-list">{documentInfo.flags.map((flag, index) => <div className="compliance-flag" key={`${flag.flag_type}-${index}`}><span className={`flag-severity flag-${String(flag.severity || 'LOW').toLowerCase()}`}>{flag.severity || 'LOW'}</span><div><strong>{humanize(flag.flag_type)}</strong><p>{flag.description || 'Review this compliance indicator.'}</p>{flag.source_text && <details><summary>Show source text</summary><small>{flag.source_text}</small></details>}</div></div>)}</div>{requiresComplianceFlagReview && <label className="intake-checkbox"><input type="checkbox" checked={complianceFlagsReviewed} onChange={(event) => setComplianceFlagsReviewed(event.target.checked)} /> I have reviewed all high and critical compliance flags</label>}</div>}
            {documentSpecificHeader.length > 0 && <section className="document-specific-fields"><div className="intake-section-title"><span>V6</span><div><h2>{humanize(documentInfo.type || 'Document')} fields</h2><p>Additional fields detected for this document type. Confirm them against the source document.</p></div></div><div className="intake-field-grid">{documentSpecificHeader.map(([field, value]) => <div className="intake-field-card" key={field}><label className="field-label">{humanize(field)}<input className="field" value={extractedValue(value)} readOnly /></label>{value?.source_text && <details><summary>Source text</summary><p>{value.source_text}</p></details>}</div>)}</div></section>}
            {fields.some((item) => item.bilingual_mismatch) && <div className="bilingual-mismatch-banner"><strong>⚠ Bilingual mismatch detected</strong><span>Arabic and English versions of one or more fields differ. Review carefully.</span></div>}
            <DeclarationGate
              acknowledgements={acknowledgements}
              setAcknowledgements={setAcknowledgements}
              declarations={[
                exporterMismatch && {
                  field: 'exporter', type: 'checkbox', severity: 'warning',
                  title: 'Exporter name mismatch',
                  body: `The exporter on this document is “${values.exporter_name}” but your registered company is “${intake?.validation?.tenant_company_name}”.`,
                  confirmLabel: 'I confirm I am authorised to submit this transaction on behalf of the named exporter.',
                },
                duplicateDocument && {
                  field: 'duplicateDocumentReason', type: 'reason', severity: 'danger',
                  title: 'Duplicate document detected',
                  body: `This document was previously uploaded in Case ${duplicateDocument.case_ref}.`,
                  fieldLabel: 'Reason for resubmission',
                  placeholder: 'Explain why this document is being submitted again…',
                },
                duplicateInvoice && {
                  field: 'duplicateInvoiceReason', type: 'reason', severity: 'danger',
                  title: 'Invoice number already used',
                  body: `Invoice ${values.invoice_number} was used in Case ${duplicateInvoice.case_ref}.`,
                  fieldLabel: 'Reason for correction or amendment',
                  placeholder: 'Explain the correction or amendment…',
                },
                shipDateWarning && {
                  field: 'shipDate', type: 'checkbox', severity: 'warning',
                  title: 'Confirm ship date',
                  body: `The ship date (${values.ship_date}) is ${shipDateAge > 90 ? `${shipDateAge} days in the past` : 'more than a year away'}.`,
                  confirmLabel: 'I confirm this ship date is correct.',
                },
              ]}
            />

            {/* Avg confidence ribbon */}
            {fields.some(f => f.confidence_score > 0) && (() => {
              const scored = fields.filter(f => Number(f.confidence_score) > 0);
              const avg = scored.length ? Math.round(scored.reduce((s, f) => s + Number(f.confidence_score), 0) / scored.length * 100) : 0;
              return (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--cd-text-secondary)' }}>
                    <span style={{ fontSize: 12 }}>✦</span>
                    <span style={{ fontWeight: 700 }}>Extracted Manifest Fields</span>
                    <span style={{ color: 'var(--cd-text-muted)' }}>— {scored.length} fields extracted from document</span>
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 700, fontFamily: 'var(--cd-font-mono)', color: avg >= 85 ? '#34D399' : avg >= 60 ? '#FBBF24' : '#F87171' }}>
                    AVG CONFIDENCE: {avg}%
                  </span>
                </div>
              );
            })()}

            <section className="intake-review-section">
              <div className="intake-section-title"><span>01</span><div><h2>Transaction details</h2><p>Confirm the commercial transaction context.</p></div></div>
              <label className="field-label">Case reference<input className="field" value={caseRef} onChange={(event) => setCaseRef(event.target.value)} /></label>
              <div className="intake-field-grid">{renderField('destination_country', 'Destination country')}{renderField('invoice_number', 'Invoice number')}{renderField('incoterms', 'Incoterms')}{renderField('ship_date', 'Planned ship date', 'date')}{renderField('total_value', 'Declared value')}{renderField('currency', 'Currency')}</div>
            </section>
            {lineItems.length > 0 && <section className="intake-review-section"><div className="intake-section-title"><span>05</span><div><h2>Extracted line items ({lineItems.length})</h2><p>Every product line will be stored and screened separately. Confirm or edit each one.</p></div></div><div className="line-items-table-wrap"><table className="line-items-table"><thead><tr><th>Line</th><th>Description</th><th>Part / HS code</th><th>Quantity</th><th>Unit price</th><th>Currency</th></tr></thead><tbody>{lineItems.map((item) => <tr key={item.line_number}><td>{item.line_number}</td><td><input className="field" value={nestedValue(item, 'description')} onChange={(event) => updateLineItem(item.line_number, 'description', event.target.value)} /></td><td><input className="field" value={nestedValue(item, 'part_number') || nestedValue(item, 'hs_code')} onChange={(event) => updateLineItem(item.line_number, 'part_number', event.target.value)} /></td><td><input className="field" value={nestedValue(item, 'quantity')} onChange={(event) => updateLineItem(item.line_number, 'quantity', event.target.value)} /></td><td><input className="field" value={nestedValue(item, 'unit_price')} onChange={(event) => updateLineItem(item.line_number, 'unit_price', event.target.value)} /></td><td>{nestedValue(item, 'currency') || '—'}</td></tr>)}</tbody></table></div></section>}

            <section className="intake-review-section">
              <div className="intake-section-title"><span>02</span><div><h2>Declared end use</h2><p>This field requires your personal confirmation.</p></div></div>
              {renderField('declared_end_use', 'Declared end use *', 'textarea')}
              <EndUseSuggestions value={values.declared_end_use} onChange={(nextValue) => setField('declared_end_use', nextValue)} />
              <div className="intake-end-use-confirm">
                <div className="intake-end-use-confirm-warning">
                  ⚠ You must confirm the declared end use before submitting. This carries personal regulatory liability under AWG §18/19.
                </div>
                <label className="intake-checkbox-large">
                  <input type="checkbox" checked={acknowledgements.endUse} onChange={(event) => setAcknowledgements((current) => ({ ...current, endUse: event.target.checked }))} />
                  I confirm the declared end use is accurate and complete
                </label>
              </div>
            </section>

            <section className="intake-review-section">
              <div className="intake-section-title"><span>03</span><div><h2>Parties</h2><p>Match extracted parties to your registry or create them on submission.</p></div></div>
              <div className="intake-party-list">{parties.map((party) => <div className="intake-party-card" key={party.key}><div className="intake-party-card-heading"><span className="eyebrow">{partyRoles[party.key] || party.role}</span><select className="field intake-role-select" value={partyRoles[party.key] || party.role} onChange={(event) => setPartyRoles((current) => ({ ...current, [party.key]: event.target.value }))}><option>EXPORTER</option><option>CONSIGNEE</option><option>END_USER</option><option>ULTIMATE_CONSIGNEE</option></select></div><PartyPicker party={party} onChange={(nextParty) => updateParty(party.key, nextParty)} /></div>)}</div>
            </section>

            <section className="intake-review-section">
              <div className="intake-section-title"><span>04</span><div><h2>Product</h2><p>Confirm the goods that will be screened and classified.</p></div></div>
              <div className="intake-field-grid">{renderField('product_description', 'Product description', 'textarea')}{renderField('part_number', 'Part number / HS code')}{renderField('quantity', 'Quantity + unit')}</div>
            </section>
          </div>
          <aside className="intake-document-panel">
            <div className="intake-document-panel-inner">
              <p className="eyebrow">{files.length > 1 ? `Your documents (${files.length})` : 'Your document'}</p>
              <h2>{files.length > 1 ? `${files.length} documents merged` : (file?.name || 'Commercial document')}</h2>
              <p className="muted">{files.length > 1 ? files.map((f) => f.name).join(', ') : (file ? `${formatSize(file.size)} · ${file.type || 'document'}` : 'Uploaded document')}</p>
              <div className="intake-preview">
                {previewUrl ? <img src={previewUrl} alt="Uploaded document preview" /> : <><DocumentIcon /><strong>{file?.name || 'Document uploaded'}</strong><span>{file?.type?.includes('pdf') ? 'PDF preview is available in the case dossier.' : 'Document uploaded and stored securely.'}</span></>}
              </div>
              <button type="button" className="intake-replace-link" onClick={() => { setStep(1); setIntake(null); setFiles([]); }}>Having trouble? Upload a different document</button>
            </div>
          </aside>
          <div className="intake-review-footer-fixed">
            <button type="button" className="cd-btn cd-btn-secondary" style={{ fontSize: 12 }} onClick={() => setStep(1)}>← Back to Upload</button>
            <div className="footer-right" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {submitState.error && <span style={{ fontSize: 11, color: 'var(--cd-status-blocked-text)' }}>{submitState.error}</span>}
              {!canSubmit && !submitState.busy && !submitState.error && (
                <span style={{ fontSize: 11, color: 'var(--cd-status-pending-text)', fontFamily: 'var(--cd-font-mono)' }}>
                  {!acknowledgements.endUse ? '⚠ Confirm declared end use above' : !requiredFieldsPresent ? '⚠ Fill destination, end use and all parties' : '⚠ Complete all required conditions'}
                </span>
              )}
              <button
                className="cd-btn cd-btn-primary"
                style={{ fontSize: 12, fontWeight: 700, padding: '8px 18px' }}
                disabled={!canSubmit}
                title={!canSubmit ? (!acknowledgements.endUse ? 'Please confirm the declared end use above' : 'Please complete all required fields') : undefined}
              >
                {submitState.busy ? 'Submitting…' : 'Launch 9-Agent Screening →'}
              </button>
            </div>
          </div>
        </form>
      )}

      {step === 3 && (
        <section className="intake-submitted">
          <div className="intake-submitted-check">✓</div>
          <p className="eyebrow">Step 3 / submitted</p>
          <h1>Case submitted for review</h1>
          <p className="intake-submitted-ref">Case reference <strong>{submitted?.case_ref || caseRef}</strong></p>
          <div className="intake-progress-tracker">
            {!progress && <div className="intake-queued-card"><span className="intake-spinner" /><div><strong>Compliance orchestration queued</strong><p>The case has been submitted and the screening workflow will begin shortly.</p></div></div>}
            {progress?.blocked && <div className="callout callout-danger mb-4"><strong>Case blocked — sanctions match detected</strong><span>Orchestration stopped and this case requires compliance review.</span></div>}
            {progress?.ceco_review_required && <div className="callout callout-warning mb-4"><strong>This case requires CECO review before proceeding</strong></div>}
            {progress?.steps?.length > 0 && (
              <div style={{ maxWidth: 440, margin: '8px auto 0', textAlign: 'left' }}>
                {progress.steps.map((item, i) => {
                  const status = String(item.status || '').toUpperCase();
                  const isLast = i === progress.steps.length - 1;
                  const done = status === 'COMPLETE';
                  const running = status === 'RUNNING';
                  const blocked = status === 'BLOCKED';
                  const color = done ? '#34D399' : running ? '#FBBF24' : blocked ? '#F87171' : 'var(--cd-text-muted)';
                  const ring = done ? 'rgba(52,211,153,0.4)' : running ? 'rgba(251,191,36,0.5)' : blocked ? 'rgba(248,113,113,0.5)' : 'var(--cd-border-default)';
                  const bg = done ? 'rgba(52,211,153,0.12)' : running ? 'rgba(251,191,36,0.12)' : blocked ? 'rgba(248,113,113,0.12)' : 'var(--cd-bg-surface-raised)';
                  return (
                    <div style={{ display: 'flex', gap: 14 }} key={item.name}>
                      {/* node + connector */}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <div style={{ width: 32, height: 32, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: bg, border: `1px solid ${ring}`, flexShrink: 0 }}>
                          {done ? <CheckCircle2 size={16} style={{ color }} />
                            : blocked ? <AlertOctagon size={16} style={{ color }} />
                            : running ? <span className="intake-spinner" />
                            : <Clock size={16} style={{ color }} />}
                        </div>
                        {!isLast && <div style={{ width: 2, flex: 1, minHeight: 22, background: done ? 'rgba(52,211,153,0.4)' : 'var(--cd-border-default)', margin: '4px 0' }} />}
                      </div>
                      {/* label */}
                      <div style={{ paddingTop: 5, paddingBottom: isLast ? 0 : 14 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)' }}>{item.name}</div>
                        <div style={{ fontSize: 12, color, marginTop: 2, fontWeight: 500 }}>
                          {item.result || (running ? 'Running…' : done ? 'Clear' : blocked ? 'Blocked' : 'Waiting')}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex flex-wrap justify-center gap-3"><Link className="button-primary" to={`/cases/${submitted?.case_id}`}>View full case</Link><button type="button" className="button-secondary" onClick={() => { setStep(1); setIntake(null); setSubmitted(null); setFile(null); setFiles([]); }}>Submit another case</button></div>
        </section>
      )}
    </div>
  );
}
