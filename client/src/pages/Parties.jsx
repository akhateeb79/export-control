import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';
import { getSession } from '../lib/auth';

const initial = {
  legal_name: '',
  arabic_name: '',
  name_script: 'LATIN',
  country_code: '',
  registration_no: '',
  address: ''
};

export default function Parties() {
  const readOnly = getSession()?.user?.role === 'COMPLIANCE_VIEWER';
  const [query, setQuery] = useState('');
  const [parties, setParties] = useState([]);
  const [form, setForm] = useState(initial);
  const [importFile, setImportFile] = useState(null);
  const [state, setState] = useState({ busy: false, importing: false, error: '' });

  async function load(search = query) {
    try {
      const result = await apiFetch(`/api/v1/parties?q=${encodeURIComponent(search)}&limit=100`);
      setParties(result.parties || []);
      setState((previous) => ({ ...previous, error: '' }));
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => load(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  async function addParty(event) {
    event.preventDefault();
    setState({ busy: true, error: '' });
    try {
      await apiFetch('/api/v1/parties', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          country_code: form.country_code ? form.country_code.toUpperCase() : undefined
        })
      });
      setForm(initial);
      await load();
      setState({ busy: false, error: '' });
    } catch (error) {
      setState({ busy: false, error: errorMessage(error) });
    }
  }

  async function importParties(event) {
    event.preventDefault();
    if (!importFile) return;
    setState((previous) => ({ ...previous, importing: true, error: '' }));
    try {
      const body = new FormData();
      body.append('file', importFile);
      const result = await apiFetch('/api/v1/features/parties/import', { method: 'POST', body });
      setImportFile(null);
      event.currentTarget.reset();
      await load();
      setState((previous) => ({ ...previous, importing: false, error: `${result.imported || 0} parties imported.` }));
    } catch (error) {
      setState((previous) => ({ ...previous, importing: false, error: errorMessage(error) }));
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px' }}>
        <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Registry / counterparties</div>
        <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>Parties</h1>
        <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Maintain the tenant party registry used by compliance cases.</p>
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {state.error && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{state.error}</div>}
      {!readOnly && <section className="cd-card" style={{ padding: 20 }}>
        <div style={{ marginBottom: 14 }}><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Add party</div><h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>New registry entry</h2></div>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={addParty}>
          <input className="field" required placeholder="English legal name" value={form.legal_name} onChange={(event) => setForm({ ...form, legal_name: event.target.value })} />
          <input className="field" dir="rtl" placeholder="Arabic legal name (optional)" value={form.arabic_name} onChange={(event) => setForm({ ...form, arabic_name: event.target.value })} />
          <select className="field" value={form.name_script} onChange={(event) => setForm({ ...form, name_script: event.target.value })}><option>LATIN</option><option>ARABIC</option></select>
          <input className="field uppercase" maxLength="2" placeholder="Country code" value={form.country_code} onChange={(event) => setForm({ ...form, country_code: event.target.value })} />
          <input className="field" placeholder="Registration number" value={form.registration_no} onChange={(event) => setForm({ ...form, registration_no: event.target.value })} />
          <textarea className="field min-h-24 md:col-span-2" placeholder="Address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
          <button className="cd-btn cd-btn-primary md:col-span-2 md:justify-self-end" disabled={state.busy}>{state.busy ? 'Adding…' : 'Add party'}</button>
        </form>
      </section>}
      {!readOnly && <section className="cd-card" style={{ padding: 20 }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}><div><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Bulk intake</div><h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>Import parties</h2></div><span style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>CSV: legal_name, country_code, registration_no, address</span></div><form className="flex flex-wrap items-center gap-3" onSubmit={importParties}><input className="field" required type="file" accept=".csv,text/csv" onChange={(event) => setImportFile(event.target.files?.[0] || null)} /><button className="cd-btn cd-btn-secondary" disabled={state.importing}>{state.importing ? 'Importing…' : 'Import CSV'}</button></form></section>}
      <section className="cd-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}><div><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Search</div><h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>Party registry</h2></div><span style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{parties.length} results</span></div>
        <input className="field mb-4" placeholder="Search English or Arabic name, country, or registration" value={query} onChange={(event) => setQuery(event.target.value)} />
        {!parties.length ? <div style={{ fontSize: 12, color: 'var(--cd-text-muted)', padding: '20px 0', textAlign: 'center' }}>No parties found.</div> : (
           <div style={{ overflowX: 'auto' }}><table className="cd-table"><thead><tr><th>Name</th><th>Arabic name</th><th>Country</th><th>Registration</th><th>Address</th><th /></tr></thead><tbody>{parties.map((party) => <tr key={party.id}><td style={{ color: 'var(--cd-text-primary)' }}><Link style={{ fontWeight: 600 }} to={`/parties/${party.id}`}>{party.legal_name}</Link><span style={{ display: 'block', fontFamily: 'var(--cd-font-mono)', fontSize: 10, color: 'var(--cd-text-muted)' }}>{party.id}</span></td><td dir="rtl">{party.arabic_name || '—'}</td><td>{party.country_code || '—'}</td><td>{party.registration_no || '—'}</td><td>{party.address || '—'}</td><td><Link className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} to={`/parties/${party.id}/risk`}>Risk profile</Link></td></tr>)}</tbody></table></div>
        )}
      </section>
      </div>
    </div>
  );
}