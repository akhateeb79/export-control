import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED'];
const severity = ['MINOR', 'MAJOR', 'CRITICAL'];

function Field({ label, children }) {
  return <label className="field-label">{label}{children}</label>;
}

export default function ICPAudit() {
  const [tab, setTab] = useState('audits');
  const [payload, setPayload] = useState({ audits: [], corrective_actions: [] });
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [selectedAudit, setSelectedAudit] = useState(null);
  const [selectedReport, setSelectedReport] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    const [response, userResponse] = await Promise.all([
      apiFetch('/api/v1/icp/audits'),
      apiFetch('/api/v1/icp/users')
    ]);
    setPayload(response);
    setUsers(userResponse.users || []);
    if (tab === 'whistleblower') {
      const reportResponse = await apiFetch('/api/v1/icp/whistleblower');
      setReports(reportResponse.reports || []);
    }
  }

  useEffect(() => {
    load().catch((requestError) => setError(requestError.message));
  }, [tab]);

  async function postForm(event, path, success) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const form = new FormData(event.currentTarget);
      const body = Object.fromEntries([...form.entries()].filter(([, value]) => value !== ''));
      if (body.criteria_scores) body.criteria_scores = JSON.parse(body.criteria_scores);
      await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
      await load();
      event.currentTarget.reset();
      setMessage(success);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateAction(id, status) {
    try {
      await apiFetch(`/api/v1/icp/corrective-actions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      await load();
      setMessage(`Action moved to ${status}.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function updateReport(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const form = new FormData(event.currentTarget);
      await apiFetch(`/api/v1/icp/whistleblower/${selectedReport.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: form.get('status'),
          resolution_notes: form.get('resolution_notes')
        })
      });
      await load();
      setSelectedReport(null);
      setMessage('Whistleblower report updated.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme / Assurance</div><h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>BAFA ICP — Audits & Corrective Actions (Criterion 8)</h1><p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Record audits, close evidence gaps, and review confidential reports.</p></div>
        <div style={{ display: 'flex', gap: 8 }}><a className="cd-btn cd-btn-secondary" href="/whistleblower" target="_blank" rel="noreferrer">Public submission form ↗</a><button className="cd-btn cd-btn-primary" onClick={() => load().catch((requestError) => setError(requestError.message))}>Refresh assurance</button></div>
      </div>
      <div style={{ display: 'flex', gap: 4, padding: '0 24px', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        {[['audits', 'Audit log'], ['actions', 'Corrective actions'], ['whistleblower', 'Whistleblower']].map(([key, label]) => <button key={key} onClick={() => setTab(key)} style={{ padding: '8px 14px', fontSize: 11, fontWeight: tab === key ? 700 : 500, color: tab === key ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)', background: 'none', border: 'none', borderBottom: tab === key ? '2px solid var(--cd-accent-primary)' : '2px solid transparent', cursor: 'pointer', fontFamily: 'var(--cd-font-mono)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</button>)}
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {message && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-approved-bg)', border: '1px solid var(--cd-status-approved-border)', color: 'var(--cd-status-approved-text)', fontSize: 12 }}>{message}</div>}
      {error && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{error}</div>}

      {tab === 'audits' && (
        <div className="grid gap-5">
          <section className="cd-card">
            <div className="section-heading"><div><p className="eyebrow">History</p><h2>Audit log</h2></div></div>
            <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => postForm(event, '/api/v1/icp/audits', 'Audit scheduled.')}>
              <Field label="Audit type"><select className="field" name="audit_type"><option>PROCESS_RELATED</option><option>SYSTEM_RELATED</option></select></Field>
              <Field label="Conducted by"><input className="field" name="conducted_by_name" /></Field>
              <Field label="Conducted date"><input className="field" name="conducted_date" type="date" required /></Field>
              <Field label="Next audit due"><input className="field" name="next_audit_due" type="date" /></Field>
              <Field label="Scope"><textarea className="field" name="audit_scope" /></Field>
              <button className="cd-btn cd-btn-primary w-fit self-end" disabled={saving}>Schedule audit</button>
            </form>
            <table className="data-table mt-5">
              <thead><tr><th>Date</th><th>Type</th><th>Conducted by</th><th>Result</th><th>Next due</th></tr></thead>
              <tbody>{payload.audits.map((audit) => <tr key={audit.id} onClick={() => setSelectedAudit(audit)}><td>{audit.conducted_date}</td><td>{audit.audit_type}</td><td>{audit.conducted_by_name || '—'}</td><td><span className="chip">{audit.overall_result || 'OPEN'}</span></td><td>{audit.next_audit_due || '—'}</td></tr>)}</tbody>
            </table>
            {!payload.audits.length && <div className="empty-state">No audits recorded yet. Schedule the first review above.</div>}
          </section>
          {selectedAudit && <AuditDetail audit={selectedAudit} users={users} onClose={() => setSelectedAudit(null)} onSubmit={postForm} saving={saving} />}
        </div>
      )}

      {tab === 'actions' && (
        <section className="icp-kanban">
          {statuses.map((status) => <div className="icp-kanban-column" key={status} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { const id = event.dataTransfer.getData('text/plain'); if (id) updateAction(id, status); }}>
            <div className="section-heading"><h2>{status}</h2><span className="chip">{payload.corrective_actions.filter((action) => action.status === status).length}</span></div>
            {payload.corrective_actions.filter((action) => action.status === status).map((action) => <article className="panel icp-action-card" draggable key={action.id} onDragStart={(event) => event.dataTransfer.setData('text/plain', action.id)}><div className="flex justify-between"><span className="chip">C{action.criterion_reference || '—'}</span><span className={`severity-${action.severity.toLowerCase()}`}>{action.severity}</span></div><p className="mt-3 text-sm text-slate-200">{action.finding_description}</p><p className="muted mt-3">{action.assigned_to_email || 'Assigned user'} · due {action.due_date}</p></article>)}
          </div>)}
        </section>
      )}

      {tab === 'whistleblower' && <section className="cd-card">
        <div className="section-heading"><div><p className="eyebrow">Confidential channel</p><h2>Whistleblower reports</h2></div></div>
        <table className="data-table"><thead><tr><th>Submitted</th><th>Category</th><th>Status</th></tr></thead><tbody>{reports.map((report) => <tr key={report.id} onClick={() => setSelectedReport(report)}><td>{new Date(report.submitted_at).toLocaleString()}</td><td>{report.category}</td><td><span className="chip">{report.status}</span></td></tr>)}</tbody></table>
        {!reports.length && <div className="empty-state">No reports submitted — whistleblower channel is active.</div>}
        {selectedReport && <form className="panel mt-5" onSubmit={updateReport}><div className="section-heading"><div><p className="eyebrow">Report detail</p><h2>{selectedReport.category}</h2></div><button type="button" className="cd-btn cd-btn-secondary" onClick={() => setSelectedReport(null)}>Close ×</button></div><p className="text-sm leading-6 text-slate-300">{selectedReport.description}</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><Field label="Status"><select className="field" name="status" defaultValue={selectedReport.status}><option>OPEN</option><option>UNDER_REVIEW</option><option>CLOSED</option></select></Field><Field label="Resolution notes"><textarea className="field" name="resolution_notes" defaultValue={selectedReport.resolution_notes || ''} /></Field></div><button className="cd-btn cd-btn-primary mt-4" disabled={saving}>Save report</button></form>}
      </section>}
      </div>
    </div>
  );
}

function AuditDetail({ audit, users, onClose, onSubmit, saving }) {
  return <section className="cd-card">
    <div className="section-heading"><div><p className="eyebrow">Audit detail</p><h2>{audit.audit_type} · {audit.conducted_date}</h2></div><button className="cd-btn cd-btn-secondary" onClick={onClose}>Close ×</button></div>
    <p className="text-sm leading-6 text-slate-400">{audit.findings_summary || 'No findings summary recorded.'}</p>
    <div className="icp-score-bars">{Object.entries(audit.criteria_scores || {}).map(([key, value]) => <div key={key}><span>C{key}</span><i><b style={{ width: `${Number(value)}%` }} /></i><strong>{value}%</strong></div>)}</div>
    <form className="mt-5 grid gap-3 sm:grid-cols-2" onSubmit={(event) => onSubmit(event, '/api/v1/icp/corrective-actions', 'Corrective action created.')}>
      <input type="hidden" name="audit_log_id" value={audit.id} />
      <Field label="Finding"><textarea className="field" name="finding_description" required /></Field>
      <Field label="Criterion"><select className="field" name="criterion_reference">{[1,2,3,4,5,6,7,8,9].map((number) => <option key={number}>{number}</option>)}</select></Field>
      <Field label="Severity"><select className="field" name="severity">{severity.map((level) => <option key={level}>{level}</option>)}</select></Field>
      <Field label="Assigned to"><select className="field" name="assigned_to" required><option value="">Select a tenant user</option>{users.map((user) => <option value={user.id} key={user.id}>{user.display_name} · {user.email}</option>)}</select></Field>
      <Field label="Due date"><input className="field" name="due_date" type="date" required /></Field>
      <button className="cd-btn cd-btn-primary w-fit" disabled={saving}>Add corrective action</button>
    </form>
  </section>;
}