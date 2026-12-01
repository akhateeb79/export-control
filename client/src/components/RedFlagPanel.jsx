import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const ACTIVE_STATES = ['SCREENING', 'PENDING_DECISION', 'AWAITING_CECO_REVIEW', 'DRAFT'];

const CATEGORY_LABELS = {
  PROCUREMENT_ATTEMPT: 'Procurement Attempt (Section 5.1)',
  EXPERTISE_TRANSFER: 'Intangible Technology Transfer (Section 5.2)',
  TERRORISM_RISK: 'Terrorism Risk (Section 5.3)'
};

const LABEL_MAP = {
  'rf.identity_unclear': 'Customer identity unclear or evasive about identity',
  'rf.destination_evasive': 'Customer does not answer questions about destination or intended end use',
  'rf.end_use_inconsistent': 'Declared end use is inconsistent with the goods or customer profile',
  'rf.unusual_payment': 'Unusual or atypical payment terms or method requested',
  'rf.excessive_quantity': 'Quantity ordered is excessive for the stated purpose',
  'rf.no_after_sales': 'Customer declines after-sales service, training, or installation',
  'rf.overspec_for_use': 'Product is over-specified for the stated application',
  'rf.unfamiliar_with_product': 'Customer appears unfamiliar with the product specifications',
  'rf.third_party_freight': 'Unusual logistics or third-party freight forwarding arrangement',
  'rf.new_customer_embargoed': 'New or unknown customer in or near an embargoed country',
  'rf.inconsistent_docs': 'Shipping documents are inconsistent or contain errors',
  'rf.proscribed_country_transit': 'Goods are transiting through a country subject to arms embargo',
  'rf.known_entity_listed': 'Customer or end-user appears on a denial/watch list',
  'rf.packaging_mislabelled': 'Request to mislabel or under-declare goods in shipping documents',
  'rf.price_manipulation': 'Request to manipulate the declared price or value',
  'rf.itt_no_employment': 'Foreign national receives technology access without employment relationship',
  'rf.itt_foreign_national': 'Technology is being transferred to a foreign national',
  'rf.itt_classified_project': 'Technology relates to a classified or sensitive project',
  'rf.itt_emailed_tech_data': 'Technical data sent by email to a foreign recipient',
  'rf.itt_online_access': 'Foreign person given online access to controlled technical data',
  'rf.itt_verbal_transfer': 'Verbal or oral technology transfer to a foreign person',
  'rf.itt_conference_presentation': 'Controlled technology discussed in a conference open to foreign nationals',
  'rf.itt_training_embargoed_national': 'Training provided to a national of an embargoed country',
  'rf.terrorism_end_use_stated': 'Customer states or implies use in a weapon or terrorist application',
  'rf.terrorism_sanctioned_link': 'Customer has a documented link to a sanctioned entity or terrorism network'
};

export default function RedFlagPanel({ caseId, caseState }) {
  const [rules, setRules] = useState([]);
  const [checked, setChecked] = useState({});
  const [investigationNotes, setInvestigationNotes] = useState('');
  const [investigationCompleted, setInvestigationCompleted] = useState(false);
  const [bafaNotificationRequired, setBafaNotificationRequired] = useState(false);
  const [bafaNotificationNotes, setBafaNotificationNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    apiFetch('/api/v1/icp/red-flag-rules')
      .then(d => setRules(d.rules || []))
      .catch(() => {});
  }, []);

  if (!ACTIVE_STATES.includes(caseState)) return null;

  const groups = {};
  for (const r of rules) {
    const cat = r.metadata?.category || 'OTHER';
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(r);
  }

  const checkedRules = rules.filter(r => checked[r.value_code]);
  const flagCount = checkedRules.length;
  const hasCritical = checkedRules.some(r => r.metadata?.requires_notification);

  async function save() {
    setSaving(true); setSaveError(''); setSaved(false);
    try {
      await apiFetch(`/api/v1/cases/${caseId}/red-flag-assessment`, {
        method: 'POST',
        body: JSON.stringify({
          flags_identified: checkedRules.map(r => ({
            value_code: r.value_code,
            label_key: r.label_key,
            category: r.metadata?.category,
            severity: r.metadata?.severity,
            requires_notification: Boolean(r.metadata?.requires_notification)
          })),
          investigation_notes: investigationNotes || null,
          investigation_completed: investigationCompleted,
          bafa_notification_required: bafaNotificationRequired || hasCritical,
          bafa_notification_notes: bafaNotificationNotes || null
        })
      });
      setSaved(true);
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel mb-5">
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
        onClick={() => setExpanded(v => !v)}
      >
        <div>
          <p className="eyebrow">BAFA Section 5 — Red Flag Assessment</p>
          <h2 style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
            Red Flag Check
            {flagCount > 0 && <span className="badge badge-red" style={{ marginLeft: 8 }}>{flagCount} flag{flagCount === 1 ? '' : 's'}</span>}
          </h2>
        </div>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </div>

      {expanded && (
        <div style={{ marginTop: 16 }}>
          {hasCritical && (
            <div className="callout callout-danger" style={{ marginBottom: 16 }}>
              <strong>BAFA Notification May Be Required</strong>
              <span>One or more flagged items (terrorism risk or listed entity) may require notification to BAFA. Consult your CECO immediately.</span>
            </div>
          )}

          {Object.entries(CATEGORY_LABELS).map(([cat, catLabel]) => {
            const catRules = groups[cat] || [];
            if (!catRules.length) return null;
            return (
              <div key={cat} style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {catLabel}
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {catRules.map(r => (
                    <label key={r.value_code} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', fontSize: 13, padding: '8px 10px', borderRadius: 6, background: checked[r.value_code] ? 'rgba(239,68,68,0.07)' : 'transparent', border: `1px solid ${checked[r.value_code] ? 'rgba(239,68,68,0.3)' : 'transparent'}`, transition: 'all 0.15s' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(checked[r.value_code])}
                        onChange={e => setChecked(p => ({ ...p, [r.value_code]: e.target.checked }))}
                        style={{ marginTop: 2, flexShrink: 0 }}
                      />
                      <div>
                        <span style={{ color: checked[r.value_code] ? '#fca5a5' : 'var(--color-text)' }}>
                          {LABEL_MAP[r.label_key] || r.label_key}
                        </span>
                        <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--color-text-muted)' }}>{r.value_code}</span>
                        {r.metadata?.severity === 'CRITICAL' && (
                          <span className="badge badge-red" style={{ marginLeft: 6, fontSize: 10 }}>Critical</span>
                        )}
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}

          {flagCount > 0 && (
            <div style={{ marginTop: 16, padding: '16px', borderRadius: 8, border: '1px solid rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.04)' }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 12 }}>Investigation Required ({flagCount} flag{flagCount === 1 ? '' : 's'} identified)</div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label className="label">Investigation Notes</label>
                <textarea className="textarea" rows={3} value={investigationNotes}
                  onChange={e => setInvestigationNotes(e.target.value)}
                  placeholder="Document the investigation steps taken and findings" />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={investigationCompleted} onChange={e => setInvestigationCompleted(e.target.checked)} />
                Investigation has been completed and documented
              </label>
              {(hasCritical || bafaNotificationRequired) && (
                <div className="field" style={{ marginBottom: 12 }}>
                  <label className="label">BAFA Notification Notes</label>
                  <textarea className="textarea" rows={2} value={bafaNotificationNotes}
                    onChange={e => setBafaNotificationNotes(e.target.value)}
                    placeholder="Notes on BAFA notification (date, reference, channel)" />
                </div>
              )}
              {!hasCritical && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
                  <input type="checkbox" checked={bafaNotificationRequired} onChange={e => setBafaNotificationRequired(e.target.checked)} />
                  BAFA notification is required
                </label>
              )}
            </div>
          )}

          {flagCount === 0 && (
            <div style={{ padding: '12px 16px', borderRadius: 8, border: '1px solid rgba(16,185,129,0.3)', background: 'rgba(16,185,129,0.04)', fontSize: 13, color: '#6ee7b7' }}>
              No red flags identified for this case.
            </div>
          )}

          {saveError && <div className="callout callout-danger" style={{ marginTop: 12 }}>{saveError}</div>}
          {saved && <div className="callout callout-success" style={{ marginTop: 12 }}>Red flag assessment saved.</div>}

          <div style={{ marginTop: 16 }}>
            <button className="button-primary" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save Red Flag Assessment'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
