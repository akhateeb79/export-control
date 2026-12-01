import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';

const riskLevels = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

function Field({ label, children }) {
  return <label className="field-label">{label}{children}</label>;
}

function fileName(event) {
  return event.target.files?.[0]?.name || '';
}

export default function ICPSetup() {
  const [tab, setTab] = useState('programme');
  const [programme, setProgramme] = useState({});
  const [documents, setDocuments] = useState([]);
  const [users, setUsers] = useState([]);
  const [staff, setStaff] = useState([]);
  const [riskProfiles, setRiskProfiles] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [risk, setRisk] = useState({ business_activity_type: '', product_range_risk: 'LOW', customer_geography_risk: 'LOW', regulatory_exposure_score: 0, next_review_due: '' });

  async function load() {
    const [programmeResponse, documentResponse, userResponse, staffResponse, riskResponse] = await Promise.all([
      apiFetch('/api/v1/icp/programme'), apiFetch('/api/v1/icp/documents'), apiFetch('/api/v1/icp/users'), apiFetch('/api/v1/icp/staff'), apiFetch('/api/v1/icp/risk-profiles')
    ]);
    setProgramme(programmeResponse.programme || {});
    setDocuments(documentResponse.documents || []);
    setUsers(userResponse.users || []);
    setStaff(staffResponse.staff || []);
    setRiskProfiles(riskResponse.risk_profiles || []);
    const latest = riskResponse.risk_profiles?.[0];
    if (latest) setRisk(latest);
  }

  useEffect(() => { load().catch((requestError) => setError(requestError.message)); }, []);

  const currentDocument = useMemo(() => (type) => documents.find((document) => document.document_type === type && document.status === 'CURRENT'), [documents]);

  async function saveProgramme(event) {
    event.preventDefault();
    setSaving(true); setError(''); setMessage('');
    try {
      const response = await apiFetch('/api/v1/icp/programme', { method: 'PATCH', body: JSON.stringify(programme) });
      setProgramme(response.programme); setMessage('Programme details saved.');
    } catch (requestError) { setError(requestError.message); } finally { setSaving(false); }
  }

  async function uploadDocument(event, type) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const selectedFile = form.get('file_path');
    const selectedFileName = typeof selectedFile === 'string' ? selectedFile : selectedFile?.name || '';
    setSaving(true); setError(''); setMessage('');
    try {
      await apiFetch('/api/v1/icp/documents', { method: 'POST', body: JSON.stringify({
        document_type: type, title: form.get('title') || selectedFileName || type,
        file_path: selectedFileName, effective_date: form.get('effective_date') || undefined, status: 'CURRENT'
      }) });
      await load(); setMessage(`${type.replaceAll('_', ' ').toLowerCase()} uploaded and versioned.`);
      event.currentTarget.reset();
    } catch (requestError) { setError(requestError.message); } finally { setSaving(false); }
  }

  async function saveRisk(event) {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const response = riskProfiles[0]
        ? await apiFetch(`/api/v1/icp/risk-profiles/${riskProfiles[0].id}`, { method: 'PATCH', body: JSON.stringify(risk) })
        : await apiFetch('/api/v1/icp/risk-profiles', { method: 'POST', body: JSON.stringify(risk) });
      setRisk(response.risk_profile); await load(); setMessage('Risk profile saved.');
    } catch (requestError) { setError(requestError.message); } finally { setSaving(false); }
  }

  function update(key, value) { setProgramme((current) => ({ ...current, [key]: value })); }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme / Configuration</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>BAFA ICP Programme Setup</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Maintain programme ownership, organisation evidence, and the approved risk profile.</p>
        </div>
        <button className="cd-btn cd-btn-secondary" onClick={() => load().catch((requestError) => setError(requestError.message))}>Refresh evidence</button>
      </div>
      <div style={{ display: 'flex', gap: 4, padding: '0 24px', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        {[['programme', 'Programme'], ['organisation', 'Organisation'], ['risk', 'Risk profile']].map(([key, label]) => <button key={key} onClick={() => setTab(key)} style={{ padding: '8px 14px', fontSize: 11, fontWeight: tab === key ? 700 : 500, color: tab === key ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)', background: 'none', border: 'none', borderBottom: tab === key ? '2px solid var(--cd-accent-primary)' : '2px solid transparent', cursor: 'pointer', fontFamily: 'var(--cd-font-mono)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</button>)}
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {message && <div className="callout callout-success mb-5">{message}</div>}
      {error && <div className="callout callout-danger mb-5">{error}</div>}
      {tab === 'programme' && <form style={{ display: "flex", flexDirection: "column", gap: 20 }} onSubmit={saveProgramme}>
        <section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Ownership</p><h2>CECO designation</h2></div><span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 4, background: "var(--cd-bg-surface-raised)", color: "var(--cd-text-secondary)", border: "1px solid var(--cd-border-default)", fontFamily: "var(--cd-font-mono)", fontWeight: 700 }}>Tenant-scoped</span></div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 12 }}>
          <Field label="CECO user"><select className="field" value={programme.ceco_user_id || ''} onChange={(event) => update('ceco_user_id', event.target.value || null)}><option value="">Select a user</option>{users.map((user) => <option value={user.id} key={user.id}>{user.display_name} · {user.email}</option>)}</select></Field>
          <Field label="Appointment date"><input className="field" type="date" value={programme.appointment_date || ''} onChange={(event) => update('appointment_date', event.target.value)} /></Field>
          <Field label="BAFA form reference"><input className="field" value={programme.bafa_form_reference || ''} onChange={(event) => update('bafa_form_reference', event.target.value)} /></Field>
          <div className="cd-card" style={{ padding: 12 }}><span style={{ fontSize: 9, fontFamily: "var(--cd-font-mono)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--cd-text-muted)" }}>Selected CECO</span><strong className="mt-2 block text-white">{programme.ceco_name || 'No CECO designated'}</strong><span style={{ fontSize: 11, color: "var(--cd-text-muted)" }}>{programme.ceco_email || 'Select a tenant user above'}</span></div>
        </div></section>
        <section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Management commitment</p><h2>Commitment record</h2></div></div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 12 }}><Field label="Commitment date"><input className="field" type="date" value={programme.management_commitment_date || ''} onChange={(event) => update('management_commitment_date', event.target.value)} /></Field><div className="cd-card" style={{ padding: 12 }}><span style={{ fontSize: 9, fontFamily: "var(--cd-font-mono)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--cd-text-muted)" }}>Current letter</span><strong className="mt-2 block text-white">{currentDocument('COMMITMENT_LETTER')?.title || 'Not uploaded'}</strong><span style={{ fontSize: 11, color: "var(--cd-text-muted)" }}>{currentDocument('COMMITMENT_LETTER') ? `Version ${currentDocument('COMMITMENT_LETTER').version}` : 'Upload it from the Organisation tab'}</span></div></div></section>
        <section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Programme control</p><h2>Status & notes</h2></div></div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 12 }}><Field label="Programme status"><select className="field" value={programme.programme_status || 'DRAFT'} onChange={(event) => update('programme_status', event.target.value)}>{['DRAFT', 'ACTIVE', 'UNDER_REVIEW', 'SUSPENDED'].map((status) => <option key={status}>{status}</option>)}</select></Field><Field label="Chain of command / notes"><textarea className="field min-h-28" value={programme.notes || ''} onChange={(event) => update('notes', event.target.value)} /></Field></div></section>
        <button className="cd-btn cd-btn-primary" disabled={saving}>{saving ? 'Saving programme…' : 'Save programme'}</button>
      </form>}
      {tab === 'organisation' && <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Evidence</p><h2>Organisation chart</h2></div></div><DocumentForm type="ORG_CHART" onSubmit={uploadDocument} saving={saving} current={currentDocument('ORG_CHART')} /></section>
        <section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Delegation</p><h2>Deputy CECO</h2></div></div><form style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 12 }} onSubmit={async (event) => { event.preventDefault(); setSaving(true); try { const form = new FormData(event.currentTarget); await apiFetch('/api/v1/icp/staff', { method: 'POST', body: JSON.stringify({ user_id: form.get('user_id'), full_name: form.get('full_name'), email: form.get('email'), appointed_date: form.get('appointed_date'), role_in_icp: 'DEPUTY_CECO' }) }); await load(); setMessage('Deputy CECO added.'); event.currentTarget.reset(); } catch (requestError) { setError(requestError.message); } finally { setSaving(false); } }}><Field label="User"><select className="field" name="user_id" required><option value="">Select a user</option>{users.map((user) => <option value={user.id} key={user.id}>{user.display_name} · {user.email}</option>)}</select></Field><Field label="Full name"><input className="field" name="full_name" required /></Field><Field label="Appointed date"><input className="field" name="appointed_date" type="date" /></Field><button className="cd-btn cd-btn-primary" disabled={saving}>Save deputy</button></form></section>
      </div>}
      {tab === 'risk' && <form style={{ display: 'flex', flexDirection: 'column', gap: 20 }} onSubmit={saveRisk}><section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Risk analysis</p><h2>Business and regulatory exposure</h2></div></div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 12 }}><Field label="Business activity type"><input className="field" value={risk.business_activity_type || ''} onChange={(event) => setRisk({ ...risk, business_activity_type: event.target.value })} /></Field><Field label="Next review due"><input className="field" type="date" value={risk.next_review_due || ''} onChange={(event) => setRisk({ ...risk, next_review_due: event.target.value })} /></Field><Field label="Product range risk"><select className="field" value={risk.product_range_risk || 'LOW'} onChange={(event) => setRisk({ ...risk, product_range_risk: event.target.value })}>{riskLevels.map((level) => <option key={level}>{level}</option>)}</select></Field><Field label="Customer geography risk"><select className="field" value={risk.customer_geography_risk || 'LOW'} onChange={(event) => setRisk({ ...risk, customer_geography_risk: event.target.value })}>{riskLevels.map((level) => <option key={level}>{level}</option>)}</select></Field><Field label={`Regulatory exposure score: ${risk.regulatory_exposure_score || 0}`}><input type="range" min="0" max="100" value={risk.regulatory_exposure_score || 0} onChange={(event) => setRisk({ ...risk, regulatory_exposure_score: Number(event.target.value) })} /></Field></div></section><section className="cd-card" style={{ padding: 20 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}><div><p className="eyebrow">Methodology</p><h2>Risk methodology document</h2></div></div><DocumentForm type="RISK_METHODOLOGY" onSubmit={uploadDocument} saving={saving} current={currentDocument('RISK_METHODOLOGY')} /></section><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--cd-text-secondary)' }}><input type="checkbox" checked={Boolean(risk.approved_by_ceco)} onChange={(event) => setRisk({ ...risk, approved_by_ceco: event.target.checked })} /> I approve this risk profile as CECO</label><button className="cd-btn cd-btn-primary" disabled={saving}>{saving ? 'Saving risk profile…' : 'Save risk profile'}</button></form>}
      </div>
    </div>
  );
}

function DocumentForm({ type, onSubmit, saving, current }) {
  const [file, setFile] = useState('');
  return <form className="grid gap-4 sm:grid-cols-3" onSubmit={onSubmit}><Field label="Document title"><input className="field" name="title" defaultValue={current?.title || ''} required /></Field><Field label="File"><input className="field" name="file_path" type="file" onChange={(event) => setFile(fileName(event))} required={!current} /><span style={{ fontSize: 11, color: "var(--cd-text-muted)" }}>{file || current?.file_path || 'Select a file'}</span></Field><Field label="Effective date"><input className="field" name="effective_date" type="date" defaultValue={current?.effective_date || ''} /></Field><button className="cd-btn cd-btn-secondary" disabled={saving}>{saving ? 'Uploading…' : current ? 'Upload new version' : 'Upload document'}</button></form>;
}