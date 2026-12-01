import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const roles = ['CECO', 'DEPUTY_CECO', 'EXPORT_CONTROL_OFFICER', 'SALES_NOTIFIED', 'SHIPPING_NOTIFIED', 'PROJECT_MANAGER'];
const trainingTypes = ['INDUCTION', 'ANNUAL', 'REGULATORY_UPDATE', 'EXTERNAL', 'BAFA_EVENT'];

function Field({ label, children }) {
  return <label className="field-label">{label}{children}</label>;
}

export default function ICPStaff() {
  const [staff, setStaff] = useState([]);
  const [training, setTraining] = useState([]);
  const [selected, setSelected] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    const response = await apiFetch('/api/v1/icp/staff');
    setStaff(response.staff || []);
    if (selected) setSelected((response.staff || []).find((member) => member.id === selected.id) || null);
  }

  useEffect(() => { load().catch((requestError) => setError(requestError.message)); }, []);
  useEffect(() => { if (selected) apiFetch(`/api/v1/icp/training?staff_id=${selected.id}`).then((response) => setTraining(response.training || [])).catch((requestError) => setError(requestError.message)); }, [selected?.id]);

  const compliant = staff.filter((member) => member.is_active && member.qualification_verified).length;
  const active = staff.filter((member) => member.is_active).length;

  async function addStaff(event) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      const form = new FormData(event.currentTarget);
      await apiFetch('/api/v1/icp/staff', { method: 'POST', body: JSON.stringify({ full_name: form.get('full_name'), title: form.get('title'), email: form.get('email'), role_in_icp: form.get('role_in_icp'), appointed_date: form.get('appointed_date') }) });
      await load(); event.currentTarget.reset(); setMessage('Staff record added.');
    } catch (requestError) { setError(requestError.message); } finally { setSaving(false); }
  }

  async function updateStaff(body) {
    setSaving(true); setError('');
    try { await apiFetch(`/api/v1/icp/staff/${selected.id}`, { method: 'PATCH', body: JSON.stringify(body) }); await load(); setMessage('Staff record updated.'); } catch (requestError) { setError(requestError.message); } finally { setSaving(false); }
  }

  async function addTraining(event) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      const form = new FormData(event.currentTarget);
      await apiFetch('/api/v1/icp/training', { method: 'POST', body: JSON.stringify({ staff_record_id: selected.id, training_type: form.get('training_type'), topic: form.get('topic'), provider: form.get('provider'), completed_date: form.get('completed_date'), expiry_date: form.get('expiry_date') || undefined, certificate_stored: form.get('certificate_stored') === 'on' }) });
      const response = await apiFetch(`/api/v1/icp/training?staff_id=${selected.id}`); setTraining(response.training || []); await load(); event.currentTarget.reset(); setMessage('Training event logged.');
    } catch (requestError) { setError(requestError.message); } finally { setSaving(false); }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme / People</div><h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>BAFA ICP — Staff & Training (Criteria 4 & 7)</h1><p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>{compliant} of {active} active staff compliant with qualification verification.</p></div>
        <a className="cd-btn cd-btn-primary" href="#add-staff">Add staff member</a>
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {message && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-approved-bg)', border: '1px solid var(--cd-status-approved-border)', color: 'var(--cd-status-approved-text)', fontSize: 12 }}>{message}</div>}
      {error && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{error}</div>}
      <section className="cd-card" style={{ padding: 20, overflowX: 'auto' }}><table className="data-table icp-staff-table"><thead><tr><th>Name</th><th>Role in ICP</th><th>Qualified</th><th>Reliable</th><th>Last training</th><th>Expiry</th><th>Status</th></tr></thead><tbody>{staff.map((member) => <tr key={member.id} onClick={() => setSelected(member)}><td><strong className="text-white">{member.full_name}</strong><span className="muted">{member.email || 'No email'}</span></td><td><span className="chip">{member.role_in_icp}</span></td><td className={member.qualification_verified ? 'text-emerald-300' : 'text-rose-300'}>{member.qualification_verified ? '✓ Verified' : '✕ Missing'}</td><td className={member.reliability_confirmed ? 'text-emerald-300' : 'text-amber-300'}>{member.reliability_confirmed ? '✓ Confirmed' : 'Pending'}</td><td>{member.last_training_date || '—'}</td><td className={member.next_expiry_date ? 'text-amber-300' : ''}>{member.next_expiry_date || '—'}</td><td><span className={member.is_active ? 'status-healthy' : 'badge-neutral'}>{member.is_active ? 'ACTIVE' : 'INACTIVE'}</span></td></tr>)}</tbody></table>{!staff.length && <div className="empty-state">No staff records yet. Add your first staff member below.</div>}</section>
      <section className="cd-card mt-5" id="add-staff"><div className="section-heading"><div><p className="eyebrow">Organisation</p><h2>Add staff member</h2></div></div><form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={addStaff}><Field label="Full name"><input className="field" name="full_name" required /></Field><Field label="Title"><input className="field" name="title" /></Field><Field label="Email"><input className="field" name="email" type="email" /></Field><Field label="Role in ICP"><select className="field" name="role_in_icp">{roles.map((role) => <option key={role}>{role}</option>)}</select></Field><Field label="Appointed date"><input className="field" name="appointed_date" type="date" /></Field><button className="cd-btn cd-btn-primary w-fit self-end" disabled={saving}>{saving ? 'Adding…' : 'Add staff member'}</button></form></section>
      {selected && <aside className="icp-drawer cd-card" style={{ padding: 20 }}><div className="section-heading"><div><p className="eyebrow">Staff detail</p><h2>{selected.full_name}</h2><span className="chip">{selected.role_in_icp}</span></div><button className="cd-btn cd-btn-secondary" onClick={() => setSelected(null)}>Close ×</button></div><div className="grid gap-3 sm:grid-cols-2"><div className="metric"><span className="data-label">Qualification</span><strong>{selected.qualification_verified ? 'Verified' : 'Not verified'}</strong><button className="cd-btn cd-btn-secondary mt-3" onClick={() => updateStaff({ qualification_verified: !selected.qualification_verified })}>{selected.qualification_verified ? 'Mark unverified' : 'Mark qualified'}</button></div><div className="metric"><span className="data-label">Reliability</span><strong>{selected.reliability_confirmed ? 'Confirmed' : 'Not confirmed'}</strong><button className="cd-btn cd-btn-secondary mt-3" onClick={() => updateStaff({ reliability_confirmed: !selected.reliability_confirmed })}>{selected.reliability_confirmed ? 'Revoke confirmation' : 'Confirm reliability'}</button></div></div><section className="subpanel mt-4"><div className="section-heading"><div><p className="eyebrow">Evidence</p><h2>Training history</h2></div></div>{training.map((event) => <div className="icp-list-row" key={event.id}><span className="chip">{event.training_type}</span><span>{event.topic} · {event.completed_date}{event.expiry_date ? ` · expires ${event.expiry_date}` : ''}</span></div>)}{!training.length && <p className="muted">No training events recorded yet.</p>}<form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={addTraining}><Field label="Training type"><select className="field" name="training_type">{trainingTypes.map((type) => <option key={type}>{type}</option>)}</select></Field><Field label="Topic"><input className="field" name="topic" required /></Field><Field label="Provider"><input className="field" name="provider" /></Field><Field label="Completed date"><input className="field" name="completed_date" type="date" required /></Field><Field label="Expiry date"><input className="field" name="expiry_date" type="date" /></Field><label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" name="certificate_stored" /> Certificate stored</label><button className="cd-btn cd-btn-primary w-fit" disabled={saving}>Log training event</button></form></section></aside>}
      </div>
    </div>
  );
}