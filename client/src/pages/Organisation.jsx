import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { getSession } from '../lib/auth';
import { ErrorState, Skeleton, Toast } from '../components/Ui';

function errorMessage(error) {
  return error.body?.error?.details?.fields?.length
    ? `${error.message}: ${error.body.error.details.fields.join(', ')}`
    : error.message;
}

export default function Organisation() {
  const session = getSession()?.user || {};
  const canEdit = ['COMPLIANCE_ADMIN', 'CLIENT_ADMIN'].includes(session.role);
  const canGenerate = session.role === 'COMPLIANCE_ADMIN';
  const [form, setForm] = useState({ name: '', country: '', registration: '', contact: '', bafa: '' });
  const [credentials, setCredentials] = useState([]);
  const [newKey, setNewKey] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const [state, setState] = useState({ loading: true, error: '' });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  async function load() {
    setState({ loading: true, error: '' });
    try {
      const [organisation, credentialResult] = await Promise.all([
        apiFetch('/api/v1/tenants/me/organisation'),
        apiFetch('/api/v1/tenants/me/api-credentials')
      ]);
      const profile = organisation.organisation || {};
      setForm({
        name: profile.company_name || profile.name || '',
        country: profile.country_of_incorporation || '',
        registration: profile.registration_number || '',
        contact: profile.primary_compliance_email || '',
        bafa: profile.bafa_form_reference || ''
      });
      setCredentials(credentialResult.credentials || []);
      setState({ loading: false, error: '' });
    } catch (error) {
      setState({ loading: false, error: errorMessage(error) });
    }
  }

  useEffect(() => { load(); }, []);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/v1/tenants/me/organisation', {
        method: 'PATCH',
        body: JSON.stringify({
          company_name: form.name,
          country_of_incorporation: form.country,
          registration_number: form.registration,
          primary_compliance_email: form.contact,
          bafa_form_reference: form.bafa
        })
      });
      setToast({ message: 'Organisation profile updated', tone: 'success' });
    } catch (error) {
      setToast({ message: errorMessage(error), tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function generateKey() {
    try {
      const result = await apiFetch('/api/v1/tenants/me/api-credentials', { method: 'POST' });
      setNewKey(result.api_key);
      await load();
    } catch (error) {
      setToast({ message: errorMessage(error), tone: 'error' });
    }
  }

  async function revokeKey() {
    if (!confirmId) return;
    try {
      await apiFetch(`/api/v1/tenants/me/api-credentials/${confirmId}`, { method: 'DELETE' });
      setConfirmId(null);
      setToast({ message: 'API credential revoked', tone: 'success' });
      await load();
    } catch (error) {
      setToast({ message: errorMessage(error), tone: 'error' });
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(newKey);
      setToast({ message: 'API key copied', tone: 'success' });
    } catch {
      setToast({ message: 'Copy failed — copy the key manually', tone: 'error' });
    }
  }

  const S = { page: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' } };
  if (state.loading) return <div style={S.page}><div style={{ padding: 24 }}><Skeleton rows={7} /></div></div>;
  if (state.error) return <div style={S.page}><div style={{ padding: 24 }}><ErrorState message={state.error} onRetry={load} /></div></div>;

  return (
    <div style={S.page}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px' }}><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Settings / organisation</div><h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>Organisation Profile</h1><p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Maintain the organisation context used by the compliance programme and BAFA reporting.</p></div>
      <div style={{ padding: 24, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: 20 }}>
        <section className="cd-card" style={{ padding: 20 }}>
          <p className="eyebrow">Organisation details</p>
          <form onSubmit={save}>
            <div className="settings-form-grid mt-5">
              <label className="field-label">Company legal name<input className="field" required disabled={!canEdit} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
              <label className="field-label">Country of incorporation<input className="field" disabled={!canEdit} value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} /></label>
              <label className="field-label">Registration number<input className="field" disabled={!canEdit} value={form.registration} onChange={(event) => setForm({ ...form, registration: event.target.value })} /></label>
              <label className="field-label">Primary compliance contact<input className="field" type="email" disabled={!canEdit} value={form.contact} onChange={(event) => setForm({ ...form, contact: event.target.value })} /></label>
              <label className="field-label sm:col-span-2">BAFA form reference number<input className="field" disabled={!canEdit} value={form.bafa} onChange={(event) => setForm({ ...form, bafa: event.target.value })} /></label>
            </div>
            {canEdit && <button className="cd-btn cd-btn-primary mt-7" disabled={saving}>{saving ? 'Saving…' : 'Save organisation'}</button>}
          </form>
        </section>
        <section className="cd-card" style={{ padding: 20 }}>
          <p style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', margin: '0 0 8px' }}>Retention and access</p>
          <h2 className="mt-2">Retention acknowledgement</h2>
          <div className="settings-notice mt-5"><strong>{session.retention_acknowledged ? 'Acknowledged' : 'Acknowledgement required'}</strong><span>{session.retention_acknowledged ? 'The current session confirms that the retention requirement has been acknowledged.' : 'The Compliance Administrator must acknowledge the retention requirement before continuing.'}</span></div>
          <div className="api-credentials-header"><div><h2>API credentials</h2><p className="settings-muted">Keys are shown only once when generated.</p></div>{canGenerate && <button className="cd-btn cd-btn-secondary" onClick={generateKey}>Generate new API key</button>}</div>
          <div className="credential-list">{credentials.length ? credentials.map((credential) => <div className="credential-row" key={credential.id}><div><strong>{credential.key_prefix}…</strong><p>Created {new Date(credential.created_at).toLocaleDateString()} · {credential.last_used_at ? `Last used ${new Date(credential.last_used_at).toLocaleString()}` : 'Not used yet'}</p></div><div className="credential-actions"><span className={`ui-badge ${credential.revoked_at ? 'ui-badge-danger' : 'ui-badge-success'}`}>{credential.revoked_at ? 'Revoked' : 'Active'}</span>{canGenerate && !credential.revoked_at && <button className="cd-btn cd-btn-secondary" onClick={() => setConfirmId(credential.id)}>Revoke</button>}</div></div>) : <p className="settings-muted">No API credentials issued.</p>}</div>
        </section>
      </div>
      {(newKey || confirmId) && <div className="confirm-backdrop" role="dialog" aria-modal="true">{newKey ? <div className="confirm-dialog"><h3>New API key generated</h3><p>This key will only be shown once. Copy it now.</p><code className="api-key-output">{newKey}</code><div className="confirm-actions"><button className="cd-btn cd-btn-secondary" onClick={() => setNewKey('')}>Close</button><button className="cd-btn cd-btn-primary" onClick={copyKey}>Copy key</button></div></div> : <div className="confirm-dialog"><div className="confirm-icon">!</div><h3>Revoke this API credential?</h3><p>Any integration using this credential will stop authenticating immediately.</p><div className="confirm-actions"><button className="cd-btn cd-btn-secondary" onClick={() => setConfirmId(null)}>Cancel</button><button className="cd-btn cd-btn-destructive" onClick={revokeKey}>Revoke credential</button></div></div>}</div>}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}