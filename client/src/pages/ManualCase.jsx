import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';
import PartySearch from '../components/PartySearch';
import CountryCombobox from '../components/CountryCombobox';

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

const initial = {
  case_ref: '',
  destination_country: 'JO',
  stated_end_use: '',
  incoterms: '',
  planned_ship_date: '',
  party_id: '',
  party_role: 'END_USER',
  product_name: '',
  product_description: ''
};

export default function ManualCase() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [state, setState] = useState({ busy: false, error: '' });
  const update = (key, value) => setForm((previous) => ({ ...previous, [key]: value }));
  function chooseEndUse(suggestion) {
    const current = form.stated_end_use.trim();
    update('stated_end_use', current && !current.toLowerCase().includes(suggestion.toLowerCase()) ? `${current}; ${suggestion}` : current || suggestion);
  }

  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, error: '' });
    const body = {
      case_ref: form.case_ref,
      destination_country: form.destination_country.toUpperCase(),
      stated_end_use: form.stated_end_use,
      incoterms: form.incoterms || undefined,
      planned_ship_date: form.planned_ship_date || undefined,
      parties: [{ party_id: form.party_id, party_role: form.party_role }],
      products: form.product_name && form.product_description
        ? [{ name: form.product_name, description: form.product_description }]
        : []
    };
    try {
      const result = await apiFetch('/api/v1/cases', { method: 'POST', body: JSON.stringify(body) });
      navigate(`/cases/${result.case_id}`);
    } catch (error) {
      setState({ busy: false, error: errorMessage(error) });
    }
  }

  const sectionDivider = { borderTop: '1px solid var(--cd-border-subtle)', paddingTop: 24, marginTop: 8 };
  const fieldGrid2 = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 16 };

  return (
    <div style={{ background: 'var(--cd-bg-page)', minHeight: '100vh' }}>

      {/* Page header */}
      <div style={{ background: 'var(--cd-bg-surface)', borderBottom: '1px solid var(--cd-border-default)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
            <Link to="/cases/new" style={{ fontSize: 11, color: 'var(--cd-text-muted)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}>← Document intake</Link>
            <span style={{ color: 'var(--cd-border-default)' }}>/</span>
            <span style={{ fontSize: 11, color: 'var(--cd-text-secondary)' }}>Manual entry</span>
          </div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>Open a Compliance Case</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '2px 0 0' }}>Use manual entry when a commercial document is unavailable or cannot be read.</p>
        </div>
        <span style={{ fontSize: 10, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-text-muted)', padding: '3px 10px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)' }}>
          MANUAL INTAKE
        </span>
      </div>

      {/* Form */}
      <div style={{ maxWidth: 820, margin: '24px auto', padding: '0 24px' }}>
        <form
          style={{ background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 12, padding: 28, display: 'flex', flexDirection: 'column', gap: 0 }}
          onSubmit={submit}
        >
          {/* Section 1: Transaction context */}
          <div>
            <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 12 }}>
              Transaction context
            </div>
            <div style={fieldGrid2}>
              <label className="field-label">
                Case reference
                <input className="field" required value={form.case_ref} onChange={(e) => update('case_ref', e.target.value)} placeholder="e.g. EXP-2026-0042" />
              </label>
              <label className="field-label">
                <span>Destination country</span>
                <CountryCombobox value={form.destination_country} onChange={(value) => update('destination_country', value)} required />
              </label>
              <label className="field-label" style={{ gridColumn: '1 / -1' }}>
                <span>Declared end use</span>
                <textarea className="field" style={{ minHeight: 96 }} required value={form.stated_end_use} onChange={(e) => update('stated_end_use', e.target.value)} placeholder="Describe the intended end use and transaction context." />
                <small className="field-help">Use the suggestions as a starting point, then edit them to describe the actual end use.</small>
                <div className="suggestion-chip-list">
                  {END_USE_SUGGESTIONS.map((suggestion) => (
                    <button type="button" className="suggestion-chip" key={suggestion} onClick={() => chooseEndUse(suggestion)}>{suggestion}</button>
                  ))}
                </div>
              </label>
              <label className="field-label">
                Incoterms
                <input className="field" style={{ textTransform: 'uppercase' }} value={form.incoterms} onChange={(e) => update('incoterms', e.target.value)} placeholder="DAP" />
              </label>
              <label className="field-label">
                Planned ship date
                <input className="field" type="date" value={form.planned_ship_date} onChange={(e) => update('planned_ship_date', e.target.value)} />
              </label>
            </div>
          </div>

          {/* Section 2: Party */}
          <div style={sectionDivider}>
            <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 4 }}>
              End-user party
            </div>
            <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginBottom: 12 }}>Search the tenant party registry and select a counterparty.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 220px', gap: 16 }}>
              <label className="field-label">
                Party
                <PartySearch required value={form.party_id} onChange={(party) => update('party_id', party?.id || '')} />
              </label>
              <label className="field-label">
                Party role
                <select className="field" value={form.party_role} onChange={(e) => update('party_role', e.target.value)}>
                  <option>END_USER</option>
                  <option>CONSIGNEE</option>
                  <option>ULTIMATE_CONSIGNEE</option>
                </select>
              </label>
            </div>
          </div>

          {/* Section 3: Product */}
          <div style={sectionDivider}>
            <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 12 }}>
              Product <span style={{ fontWeight: 400, opacity: 0.6 }}>(optional)</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label className="field-label">
                Product name
                <input className="field" value={form.product_name} onChange={(e) => update('product_name', e.target.value)} />
              </label>
              <label className="field-label">
                Product description
                <textarea className="field" style={{ minHeight: 80 }} value={form.product_description} onChange={(e) => update('product_description', e.target.value)} />
              </label>
            </div>
          </div>

          {/* Footer */}
          <div style={{ ...sectionDivider, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
            {state.error && (
              <div style={{ flex: 1, fontSize: 11, color: 'var(--cd-status-blocked-text)', background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', borderRadius: 6, padding: '6px 12px' }}>
                {state.error}
              </div>
            )}
            <Link
              to="/cases/new"
              style={{ padding: '7px 16px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'transparent', color: 'var(--cd-text-secondary)', fontSize: 12, fontWeight: 600, textDecoration: 'none' }}
            >
              Cancel
            </Link>
            <button
              style={{ padding: '7px 20px', borderRadius: 6, background: state.busy ? 'var(--cd-border-default)' : 'var(--cd-accent-primary)', color: '#fff', fontSize: 12, fontWeight: 700, border: 'none', cursor: state.busy ? 'not-allowed' : 'pointer', opacity: state.busy ? 0.7 : 1 }}
              disabled={state.busy}
            >
              {state.busy ? 'Creating…' : 'Create case'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
