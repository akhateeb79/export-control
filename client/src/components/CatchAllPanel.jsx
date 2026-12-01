import { useState } from 'react';
import { apiFetch } from '../lib/api';

const QUESTIONS = [
  { key: 'q1_military_use', label: 'Could the goods or technology be used for military, WMD, or missile purposes, even if not explicitly stated by the customer?' },
  { key: 'q2_wmd_connection', label: 'Is there any indication the end-user or transaction is connected to the development of biological, chemical, nuclear, or radiological weapons?' },
  { key: 'q3_embargo_country', label: 'Does this transaction involve a destination, end-user, or routing connected to a country under a comprehensive arms or trade embargo?' }
];

const OPTIONS = [
  { value: 'NO', label: 'No' },
  { value: 'UNCERTAIN', label: 'Uncertain — requires investigation' },
  { value: 'YES', label: 'Yes — export may be restricted' }
];

export default function CatchAllPanel({ caseId, initialAssessment, caseRecord }) {
  const existing = initialAssessment || {};
  const [triggered, setTriggered] = useState(existing.triggered || false);
  const [answers, setAnswers] = useState({
    q1_military_use: existing.q1_military_use || '',
    q2_wmd_connection: existing.q2_wmd_connection || '',
    q3_embargo_country: existing.q3_embargo_country || ''
  });
  const [notes, setNotes] = useState(existing.notes || '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [expanded, setExpanded] = useState(Boolean(existing.triggered));

  const anyYes = Object.values(answers).some(v => v === 'YES');
  const anyUncertain = Object.values(answers).some(v => v === 'UNCERTAIN');

  async function save() {
    setSaving(true); setSaveError(''); setSaved(false);
    try {
      await apiFetch(`/api/v1/cases/${caseId}/catch-all-assessment`, {
        method: 'POST',
        body: JSON.stringify({ triggered, ...answers, notes })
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
          <p className="eyebrow">BAFA Catch-All Provision — §7(1) AWG</p>
          <h2 style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
            Catch-All Assessment
            {existing.triggered && <span className="badge badge-amber" style={{ marginLeft: 8 }}>Triggered</span>}
          </h2>
        </div>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </div>

      {expanded && (
        <div style={{ marginTop: 16 }}>
          <div className="callout callout-info" style={{ marginBottom: 16 }}>
            <strong>Catch-All Provision</strong>
            <span>
              Even if goods are not listed as dual-use, German law (§7(1) AWG) requires you to check whether export could contribute to
              WMD proliferation, military end-use in embargoed countries, or terrorism. If in doubt, contact BAFA before export.
            </span>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 14, marginBottom: 20 }}>
            <input type="checkbox" checked={triggered} onChange={e => setTriggered(e.target.checked)} />
            <span>Catch-all provision applies to this transaction (uncontrolled goods with suspicious end-use indicators)</span>
          </label>

          <div style={{ display: 'grid', gap: 16 }}>
            {QUESTIONS.map(q => (
              <div key={q.key} style={{ padding: '12px 14px', borderRadius: 8, border: '1px solid var(--color-border)', background: 'var(--color-surface-raised)' }}>
                <div style={{ fontSize: 13, marginBottom: 10 }}>{q.label}</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {OPTIONS.map(opt => (
                    <label key={opt.value} style={{
                      display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13,
                      padding: '6px 12px', borderRadius: 6, border: `1px solid ${answers[q.key] === opt.value ? (opt.value === 'YES' ? '#ef4444' : opt.value === 'UNCERTAIN' ? '#f59e0b' : '#10b981') : 'var(--color-border)'}`,
                      background: answers[q.key] === opt.value ? (opt.value === 'YES' ? 'rgba(239,68,68,0.08)' : opt.value === 'UNCERTAIN' ? 'rgba(245,158,11,0.08)' : 'rgba(16,185,129,0.08)') : 'transparent'
                    }}>
                      <input type="radio" name={q.key} value={opt.value}
                        checked={answers[q.key] === opt.value}
                        onChange={e => setAnswers(p => ({ ...p, [q.key]: e.target.value }))} />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {(anyYes || anyUncertain) && (
            <div className={`callout ${anyYes ? 'callout-danger' : 'callout-warning'}`} style={{ marginTop: 16 }}>
              <strong>{anyYes ? 'Export May Be Prohibited' : 'Further Investigation Required'}</strong>
              <span>
                {anyYes
                  ? 'Based on your answers, this transaction may be prohibited without a licence under the BAFA catch-all provision. Do not export until a licence determination has been made.'
                  : 'You have indicated uncertainty about one or more catch-all questions. Conduct further due diligence and consult your CECO before proceeding.'}
              </span>
            </div>
          )}

          <div className="field" style={{ marginTop: 16 }}>
            <label className="label">Notes</label>
            <textarea className="textarea" rows={2} value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Record the rationale, investigation steps, or BAFA consultation details" />
          </div>

          {saveError && <div className="callout callout-danger" style={{ marginTop: 12 }}>{saveError}</div>}
          {saved && <div className="callout callout-success" style={{ marginTop: 12 }}>Catch-all assessment saved.</div>}

          <div style={{ marginTop: 16 }}>
            <button className="button-primary" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save Catch-All Assessment'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
