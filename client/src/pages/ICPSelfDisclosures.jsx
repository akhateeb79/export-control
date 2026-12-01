import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const DISCLOSURE_TYPES = ['VOLUNTARY', 'MANDATORY', 'INTERNAL'];
const STATUSES = ['DRAFT', 'SUBMITTED', 'CLOSED'];

function formatDate(v) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const EMPTY = {
  disclosure_type: 'VOLUNTARY',
  violation_description: '',
  violation_date: '',
  discovery_date: '',
  disclosed_to: '',
  reference_number: '',
  legal_counsel_involved: false,
  status: 'DRAFT'
};

export default function ICPSelfDisclosures() {
  const [disclosures, setDisclosures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  async function load() {
    try {
      const data = await apiFetch('/api/v1/icp/self-disclosures');
      setDisclosures(data.disclosures || []);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const f = (k) => (e) => setForm(p => ({ ...p, [k]: e.target.value }));

  async function save() {
    setSaving(true); setSaveError('');
    try {
      await apiFetch('/api/v1/icp/self-disclosures', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setShowForm(false);
      setForm(EMPTY);
      await load();
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>Self-Disclosure Records</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Maintain a confidential register of voluntary and mandatory self-disclosures to export control authorities.</p>
        </div>
        <button className="cd-btn cd-btn-primary" onClick={() => setShowForm(v => !v)}>
          {showForm ? 'Cancel' : '+ Record Disclosure'}
        </button>
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>

      <div className="callout callout-warning" style={{ marginBottom: 24 }}>
        <strong>Legal Sensitivity Notice</strong>
        <span>
          This register contains legally sensitive information. Access is restricted to CECO and Compliance Admin only.
          Consult legal counsel before submitting any disclosure to a government authority.
          Records in this register must be retained for a minimum of 5 years.
        </span>
      </div>

      {error && <div className="callout callout-danger">{error}</div>}

      {showForm && (
        <div className="cd-card" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16 }}>New Self-Disclosure Record</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Disclosure Type</label>
              <select className="field" value={form.disclosure_type} onChange={f('disclosure_type')}>
                {DISCLOSURE_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Status</label>
              <select className="field" value={form.status} onChange={f('status')}>
                {STATUSES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Violation Date</label>
              <input className="field" type="date" value={form.violation_date} onChange={f('violation_date')} />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Discovery Date</label>
              <input className="field" type="date" value={form.discovery_date} onChange={f('discovery_date')} />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Disclosed To (Authority)</label>
              <input className="field" value={form.disclosed_to} onChange={f('disclosed_to')} placeholder="e.g. BAFA, HMRC" />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Reference Number</label>
              <input className="field" value={form.reference_number} onChange={f('reference_number')} placeholder="Authority reference (if known)" />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Violation Description</label>
              <textarea className="field" rows={3} value={form.violation_description} onChange={f('violation_description')}
                placeholder="Describe the violation or compliance issue that prompted this disclosure" />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input type="checkbox" checked={form.legal_counsel_involved}
                  onChange={e => setForm(p => ({ ...p, legal_counsel_involved: e.target.checked }))} />
                Legal counsel was involved in preparing this disclosure
              </label>
            </div>
          </div>
          {saveError && <div className="callout callout-danger" style={{ marginTop: 12 }}>{saveError}</div>}
          <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
            <button className="cd-btn cd-btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Record'}</button>
            <button className="cd-btn cd-btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ fontSize: 12, color: "var(--cd-text-muted)", padding: "24px 0", textAlign: "center" }}>Loading records…</div>
      ) : disclosures.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--cd-text-muted)", padding: "24px 0", textAlign: "center" }}>No self-disclosures recorded. Use this register to track any voluntary or mandatory disclosures made to export control authorities.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Violation Date</th>
                <th>Discovery Date</th>
                <th>Disclosed To</th>
                <th>Reference</th>
                <th>Legal Counsel</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {disclosures.map(d => (
                <tr key={d.id}>
                  <td><span className="badge">{d.disclosure_type}</span></td>
                  <td>{formatDate(d.violation_date)}</td>
                  <td>{formatDate(d.discovery_date)}</td>
                  <td>{d.disclosed_to || '—'}</td>
                  <td>{d.reference_number || '—'}</td>
                  <td>{d.legal_counsel_involved ? <span className="badge badge-teal">Yes</span> : <span className="badge">No</span>}</td>
                  <td><span className={`badge ${d.status === 'SUBMITTED' ? 'badge-amber' : d.status === 'CLOSED' ? 'badge-green' : ''}`}>{d.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  );
}
