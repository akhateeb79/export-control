import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const LICENCE_TYPES = ['INDIVIDUAL', 'GLOBAL', 'OPEN_GENERAL', 'EU_GENERAL'];
const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];

function residualPct(total, used) {
  if (!total || total <= 0) return null;
  const pct = Math.max(0, Math.min(100, Math.round(((total - used) / total) * 100)));
  return pct;
}

function expiryClass(expiry) {
  if (!expiry) return '';
  const days = Math.ceil((new Date(expiry) - Date.now()) / 86400000);
  if (days < 0) return 'badge-red';
  if (days <= 30) return 'badge-red';
  if (days <= 90) return 'badge-amber';
  return 'badge-green';
}

function formatDate(v) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const EMPTY = {
  licence_type: 'INDIVIDUAL', licence_number: '', issuing_authority: '', issue_date: '',
  expiry_date: '', status: 'ACTIVE', authorised_goods_description: '', eccn_codes: '',
  authorised_value_total: '', authorised_value_currency: 'EUR', destination_countries: '',
  conditions_text: ''
};

export default function ICPLicences() {
  const [licences, setLicences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [utilisations, setUtilisations] = useState([]);
  const [utilLoading, setUtilLoading] = useState(false);

  async function load() {
    try {
      const data = await apiFetch('/api/v1/icp/licences');
      setLicences(data.licences || []);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function viewUtilisations(id) {
    setSelectedId(id);
    setUtilLoading(true);
    try {
      const data = await apiFetch(`/api/v1/icp/licences/${id}/utilisations`);
      setUtilisations(data.utilisations || []);
    } catch { setUtilisations([]); }
    setUtilLoading(false);
  }

  async function save() {
    setSaving(true); setSaveError('');
    try {
      await apiFetch('/api/v1/icp/licences', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          eccn_codes: form.eccn_codes ? form.eccn_codes.split(',').map(s => s.trim()).filter(Boolean) : [],
          destination_countries: form.destination_countries ? form.destination_countries.split(',').map(s => s.trim().toUpperCase()).filter(Boolean) : [],
          authorised_value_total: form.authorised_value_total ? Number(form.authorised_value_total) : null
        })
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

  const f = (k) => (e) => setForm(p => ({ ...p, [k]: e.target.value }));

  const selected = licences.find(l => l.id === selectedId);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>Export Licences</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Track and monitor export authorisations, utilisations, and expiry dates.</p>
        </div>
        <button className="cd-btn cd-btn-primary" onClick={() => setShowForm(v => !v)}>
          {showForm ? 'Cancel' : '+ Add Licence'}
        </button>
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {error && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{error}</div>}

      {showForm && (
        <div className="cd-card" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16 }}>New Export Licence</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Licence Type</label>
              <select className="field" value={form.licence_type} onChange={f('licence_type')}>
                {LICENCE_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Licence Number</label>
              <input className="field" value={form.licence_number} onChange={f('licence_number')} placeholder="e.g. DE/2025/001234" />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Issuing Authority</label>
              <input className="field" value={form.issuing_authority} onChange={f('issuing_authority')} placeholder="e.g. BAFA" />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Issue Date</label>
              <input className="field" type="date" value={form.issue_date} onChange={f('issue_date')} />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Expiry Date</label>
              <input className="field" type="date" value={form.expiry_date} onChange={f('expiry_date')} />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Authorised Value</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="field" type="number" value={form.authorised_value_total} onChange={f('authorised_value_total')} placeholder="0.00" style={{ flex: 1 }} />
                <select className="field" value={form.authorised_value_currency} onChange={f('authorised_value_currency')} style={{ width: 80 }}>
                  {CURRENCIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Goods Description</label>
              <input className="field" value={form.authorised_goods_description} onChange={f('authorised_goods_description')} placeholder="Description of authorised goods" />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>ECCN Codes (comma-separated)</label>
              <input className="field" value={form.eccn_codes} onChange={f('eccn_codes')} placeholder="e.g. 3A001, EAR99" />
            </div>
            <div className="field">
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Destination Countries (comma-separated)</label>
              <input className="field" value={form.destination_countries} onChange={f('destination_countries')} placeholder="e.g. AE, SA, QA" />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="field-label" style={{ display: "block", marginBottom: 4 }}>Conditions / Restrictions</label>
              <textarea className="field" value={form.conditions_text} onChange={f('conditions_text')} rows={2} placeholder="Any special conditions attached to this licence" />
            </div>
          </div>
          {saveError && <div className="callout callout-danger" style={{ marginTop: 12 }}>{saveError}</div>}
          <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
            <button className="cd-btn cd-btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Licence'}</button>
            <button className="cd-btn cd-btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ fontSize: 12, color: "var(--cd-text-muted)", padding: "24px 0", textAlign: "center" }}>Loading licences…</div>
      ) : licences.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--cd-text-muted)", padding: "24px 0", textAlign: "center" }}>No export licences recorded yet. Add your first licence above.</div>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {licences.map(l => {
            const pct = residualPct(l.authorised_value_total, l.total_value_used);
            const daysToExpiry = l.expiry_date ? Math.ceil((new Date(l.expiry_date) - Date.now()) / 86400000) : null;
            return (
              <div key={l.id} className="cd-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 15 }}>{l.licence_number || 'No number'}</span>
                      <span className={`badge ${l.status === 'ACTIVE' ? 'badge-teal' : l.status === 'EXPIRED' ? 'badge-red' : 'badge-amber'}`}>{l.status}</span>
                      <span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 4, background: "var(--cd-bg-surface-raised)", color: "var(--cd-text-secondary)", border: "1px solid var(--cd-border-default)", fontFamily: "var(--cd-font-mono)", fontWeight: 700 }}>{l.licence_type}</span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--cd-text-muted)', marginTop: 4 }}>
                      {l.issuing_authority && <span>{l.issuing_authority} · </span>}
                      {l.authorised_goods_description && <span>{l.authorised_goods_description}</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="cd-btn cd-btn-secondary" style={{ fontSize: 12 }} onClick={() => viewUtilisations(l.id)}>
                      View utilisations
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10, marginTop: 14 }}>
                  <div className="cd-card" style={{ padding: "10px 14px" }}>
                    <div style={{ fontSize: 9, fontFamily: "var(--cd-font-mono)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em", color: "var(--cd-text-muted)", marginBottom: 2 }}>Issue Date</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "var(--cd-text-primary)" }} style={{ fontSize: 13 }}>{formatDate(l.issue_date)}</div>
                  </div>
                  <div className="cd-card" style={{ padding: "10px 14px" }}>
                    <div style={{ fontSize: 9, fontFamily: "var(--cd-font-mono)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em", color: "var(--cd-text-muted)", marginBottom: 2 }}>Expiry Date</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "var(--cd-text-primary)" }} style={{ fontSize: 13 }}>
                      <span className={`badge ${expiryClass(l.expiry_date)}`}>{formatDate(l.expiry_date)}</span>
                    </div>
                    {daysToExpiry !== null && daysToExpiry <= 90 && daysToExpiry >= 0 && (
                      <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 2 }}>Expires in {daysToExpiry} day{daysToExpiry === 1 ? '' : 's'}</div>
                    )}
                  </div>
                  {l.authorised_value_total && (
                    <div className="cd-card" style={{ padding: "10px 14px" }}>
                      <div style={{ fontSize: 9, fontFamily: "var(--cd-font-mono)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em", color: "var(--cd-text-muted)", marginBottom: 2 }}>Authorised Value</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--cd-text-primary)" }} style={{ fontSize: 13 }}>
                        {Number(l.authorised_value_total).toLocaleString()} {l.authorised_value_currency}
                      </div>
                    </div>
                  )}
                  {l.authorised_value_total && (
                    <div className="cd-card" style={{ padding: "10px 14px" }}>
                      <div style={{ fontSize: 9, fontFamily: "var(--cd-font-mono)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em", color: "var(--cd-text-muted)", marginBottom: 2 }}>Residual Value</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--cd-text-primary)" }} style={{ fontSize: 13 }}>
                        {(Number(l.authorised_value_total) - Number(l.total_value_used || 0)).toLocaleString()} {l.authorised_value_currency}
                      </div>
                    </div>
                  )}
                </div>

                {pct !== null && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--cd-text-muted)', marginBottom: 4 }}>
                      <span>Residual value</span>
                      <span>{pct}% remaining</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 3, background: 'var(--cd-bg-surface-raised)', overflow: 'hidden' }}>
                      <div style={{ height: '100%', borderRadius: 3, width: `${pct}%`, background: pct > 50 ? '#34D399' : pct > 20 ? '#f59e0b' : '#ef4444', transition: 'width 0.3s' }} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selectedId && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
          onClick={() => setSelectedId(null)}>
          <div className="cd-card" style={{ width: '100%', maxWidth: 600, maxHeight: '80vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontWeight: 600 }}>Utilisations — {selected?.licence_number || 'Licence'}</h2>
              <button className="cd-btn cd-btn-secondary" onClick={() => setSelectedId(null)}>Close</button>
            </div>
            {utilLoading ? (
              <div style={{ fontSize: 12, color: "var(--cd-text-muted)", padding: "24px 0", textAlign: "center" }}>Loading…</div>
            ) : utilisations.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--cd-text-muted)", padding: "24px 0", textAlign: "center" }}>No utilisations recorded for this licence.</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead><tr><th>Date</th><th>Value Used</th><th>Quantity</th><th>Recipient</th><th>Destination</th><th>Reference</th></tr></thead>
                  <tbody>
                    {utilisations.map(u => (
                      <tr key={u.id}>
                        <td>{formatDate(u.utilisation_date)}</td>
                        <td>{u.value_used ? Number(u.value_used).toLocaleString() : '—'}</td>
                        <td>{u.quantity_used || '—'}</td>
                        <td>{u.recipient_name || '—'}</td>
                        <td>{u.destination_country || '—'}</td>
                        <td>{u.shipment_reference || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
