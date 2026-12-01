import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const METHODS = [
  { value: 'EMAIL', label: 'Email / electronic transmission' },
  { value: 'CLOUD', label: 'Cloud / shared storage access' },
  { value: 'VERBAL', label: 'Verbal / oral communication' },
  { value: 'TRAINING', label: 'Training / instruction' },
  { value: 'CONFERENCE', label: 'Conference / presentation' },
  { value: 'DEMONSTRATION', label: 'Demonstration / on-site support' },
  { value: 'PUBLICATION', label: 'Publication / technical documents' },
  { value: 'REMOTE_ACCESS', label: 'Remote system access' },
];

const APPROVAL_ROLES = ['CECO', 'DEPUTY_CECO', 'COMPLIANCE_ADMIN', 'LEGAL'];

export default function ICPIttPolicy() {
  const [policy, setPolicy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    policy_documented: false,
    last_reviewed: '',
    covered_methods: [],
    approval_role: 'CECO',
    restricted_countries: '',
    notes: ''
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);

  async function load() {
    try {
      const data = await apiFetch('/api/v1/icp/itt-policy');
      setPolicy(data.policy || null);
      if (data.policy) {
        setForm({
          policy_documented: Boolean(data.policy.policy_documented),
          last_reviewed: data.policy.last_reviewed || '',
          covered_methods: data.policy.covered_methods || [],
          approval_role: data.policy.approval_role || 'CECO',
          restricted_countries: (data.policy.restricted_countries || []).join(', '),
          notes: data.policy.notes || ''
        });
      } else {
        setEditing(true);
      }
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  function toggleMethod(v) {
    setForm(p => ({
      ...p,
      covered_methods: p.covered_methods.includes(v)
        ? p.covered_methods.filter(m => m !== v)
        : [...p.covered_methods, v]
    }));
  }

  async function save() {
    setSaving(true); setSaveError(''); setSaved(false);
    try {
      await apiFetch('/api/v1/icp/itt-policy', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          restricted_countries: form.restricted_countries ? form.restricted_countries.split(',').map(s => s.trim().toUpperCase()).filter(Boolean) : []
        })
      });
      setSaved(true);
      setEditing(false);
      await load();
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--cd-bg-page)", color: "var(--cd-text-muted)", fontSize: 12 }}>Loading…</div>;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme · Criterion 5</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>Intangible Technology Transfer (ITT) Policy</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>BAFA requires a documented ITT process covering all technology transfer methods — email, cloud, verbal, training, and remote access.</p>
        </div>
        {!editing && (
          <button className="cd-btn cd-btn-primary" onClick={() => setEditing(true)}>Edit Policy</button>
        )}
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>

      {error && <div className="callout callout-danger">{error}</div>}

      <div className="callout callout-info" style={{ marginBottom: 24 }}>
        <strong>BAFA Section 5.2 — Intangible Technology Transfer</strong>
        <span>
          Dual-use knowledge and technology can be transferred without a physical good leaving the country.
          BAFA expects your ICP to cover all electronic and non-physical transfer methods, define approval roles,
          and restrict transfers to embargoed destinations.
        </span>
      </div>

      {!editing ? (
        <div className="cd-card">
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className={`badge ${policy?.policy_documented ? 'badge-teal' : 'badge-red'}`}>
                {policy?.policy_documented ? 'Policy Documented' : 'Not Documented'}
              </span>
              {policy?.last_reviewed && (
                <span style={{ fontSize: 13, color: 'var(--cd-text-muted)' }}>
                  Last reviewed: {new Date(policy.last_reviewed).toLocaleDateString()}
                </span>
              )}
            </div>
            {policy?.covered_methods?.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Covered Transfer Methods</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {policy.covered_methods.map(m => (
                    <span key={m} className="badge badge-teal">{METHODS.find(x => x.value === m)?.label || m}</span>
                  ))}
                </div>
              </div>
            )}
            {policy?.approval_role && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 4 }}>Approval Role</div>
                <span className="badge">{policy.approval_role}</span>
              </div>
            )}
            {policy?.restricted_countries?.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Restricted Destinations</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {policy.restricted_countries.map(c => <span key={c} className="badge badge-red">{c}</span>)}
                </div>
              </div>
            )}
            {policy?.notes && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 4 }}>Notes</div>
                <p style={{ fontSize: 13, color: 'var(--cd-text-muted)' }}>{policy.notes}</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="cd-card">
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16 }}>
            {policy ? 'Update ITT Policy' : 'Create ITT Policy'}
          </h2>

          <div style={{ display: 'grid', gap: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.policy_documented}
                onChange={e => setForm(p => ({ ...p, policy_documented: e.target.checked }))}
              />
              <span style={{ fontSize: 14 }}>ITT policy is documented and approved</span>
            </label>

            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Last Reviewed Date</label>
              <input className="field" type="date" value={form.last_reviewed}
                onChange={e => setForm(p => ({ ...p, last_reviewed: e.target.value }))} />
            </div>

            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Transfer Methods Covered by This Policy</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8, marginTop: 8 }}>
                {METHODS.map(m => (
                  <label key={m.value} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                    <input type="checkbox" checked={form.covered_methods.includes(m.value)} onChange={() => toggleMethod(m.value)} />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Approval Authority Role</label>
              <select className="field" value={form.approval_role}
                onChange={e => setForm(p => ({ ...p, approval_role: e.target.value }))}>
                {APPROVAL_ROLES.map(r => <option key={r}>{r}</option>)}
              </select>
            </div>

            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Restricted Destination Countries (comma-separated ISO codes)</label>
              <input className="field" value={form.restricted_countries}
                onChange={e => setForm(p => ({ ...p, restricted_countries: e.target.value }))}
                placeholder="e.g. IR, KP, SY, BY" />
            </div>

            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Additional Notes</label>
              <textarea className="field" rows={3} value={form.notes}
                onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
                placeholder="Internal policy notes or references" />
            </div>
          </div>

          {saveError && <div className="callout callout-danger" style={{ marginTop: 12 }}>{saveError}</div>}
          {saved && <div className="callout callout-success" style={{ marginTop: 12 }}>Policy saved successfully.</div>}

          <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
            <button className="cd-btn cd-btn-primary" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save Policy'}
            </button>
            {policy && <button className="cd-btn cd-btn-secondary" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
