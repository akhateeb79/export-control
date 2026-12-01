import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const ROLES = ['INITIATOR', 'REVIEWER', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'CLIENT_ADMIN', 'API_CLIENT', 'SUPER_ADMIN'];

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

export default function Admin({ session }) {
  const isAdmin = ['CLIENT_ADMIN', 'SUPER_ADMIN'].includes(session?.user?.role);
  const [users, setUsers] = useState([]);
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({ email: '', role: 'REVIEWER' });
  const [apiClientEmail, setApiClientEmail] = useState('');
  const [oneTime, setOneTime] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      const [userResult, auditResult] = await Promise.all([apiFetch('/api/v1/admin/users'), apiFetch('/api/v1/admin/audit-events?limit=100')]);
      setUsers(userResult.users || []);
      setEvents(auditResult.events || []);
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin]);

  async function createUser(event) {
    event.preventDefault();
    try {
      await apiFetch('/api/v1/admin/users', { method: 'POST', body: JSON.stringify(form) });
      setForm({ email: '', role: 'REVIEWER' });
      await load();
    } catch (requestError) { setError(requestError.body?.error?.code || requestError.message); }
  }

  async function deactivate(userId) {
    try { await apiFetch(`/api/v1/admin/users/${userId}/deactivate`, { method: 'POST' }); await load(); } catch (requestError) { setError(requestError.message); }
  }

  function changeUser(userId, field, value) {
    setUsers((current) => current.map((user) => user.id === userId ? { ...user, [field]: value } : user));
  }

  async function saveUser(user) {
    try {
      await apiFetch(`/api/v1/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: user.role, status: user.status || 'ACTIVE' })
      });
      await load();
    } catch (requestError) { setError(requestError.body?.error?.code || requestError.message); }
  }

  async function invite(userId) {
    try {
      const result = await apiFetch(`/api/v1/admin/users/${userId}/invite`, { method: 'POST' });
      setOneTime({ label: 'One-time setup link', value: `${window.location.origin}${result.setup_link}` });
    } catch (requestError) { setError(requestError.body?.error?.code || requestError.message); }
  }

  async function createApiClient(event) {
    event.preventDefault();
    try {
      const result = await apiFetch('/api/v1/admin/api-clients', {
        method: 'POST',
        body: JSON.stringify({ email: apiClientEmail })
      });
      setApiClientEmail('');
      setOneTime({ label: 'API key — copy now; it cannot be shown again', value: result.api_key });
      await load();
    } catch (requestError) { setError(requestError.body?.error?.code || requestError.message); }
  }

  if (!isAdmin) return null;

  return (
    <div className="page">
      <header className="page-header"><div><p className="eyebrow">Administration / restricted</p><h1>Workspace administration</h1><p className="page-subtitle">Manage tenant access and inspect the immutable compliance trail.</p></div><span className="chip">Admin access</span></header>
      {error && <div className="callout callout-danger mb-6">{error}</div>}
      {oneTime && <div className="callout callout-info mb-6"><strong>{oneTime.label}</strong><code className="mt-2 block break-all select-all text-cyan-100">{oneTime.value}</code><button className="mt-3 text-xs text-cyan-200" onClick={() => navigator.clipboard.writeText(oneTime.value)}>Copy</button></div>}
      <section className="panel">
        <div className="section-heading"><div><p className="eyebrow">Access control</p><h2>Users</h2></div><span className="muted">{users.length} users</span></div>
        <form className="grid gap-3 border-b border-white/7 pb-5 md:grid-cols-[1fr_220px_auto]" onSubmit={createUser}><input className="field" type="email" required placeholder="new.user@company.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /><select className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select><button className="button-primary">Add user</button></form>
        <div className="mt-2 overflow-x-auto"><table className="data-table"><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Credentials</th><th>Created</th><th /></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td className="text-white">{user.email}<span className="block font-mono text-[10px] text-slate-500">{user.id}</span></td><td><select className="field min-w-48" value={user.role} onChange={(event) => changeUser(user.id, 'role', event.target.value)}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select></td><td><select className="field min-w-32" value={user.status || 'ACTIVE'} onChange={(event) => changeUser(user.id, 'status', event.target.value)}><option>ACTIVE</option><option>INACTIVE</option></select></td><td><span className={user.credentials_active ? 'text-emerald-300' : 'text-slate-500'}>{user.credentials_active ? 'Active' : 'Not set'}</span></td><td>{formatDate(user.created_at)}</td><td><div className="flex flex-wrap gap-2"><button className="text-xs text-cyan-200" onClick={() => saveUser(user)}>Save</button>{user.role !== 'API_CLIENT' && <button className="text-xs text-cyan-200" onClick={() => invite(user.id)}>Invite</button>}{user.id !== session.user.user_id && user.credentials_active && <button className="text-xs text-rose-300 hover:text-rose-200" onClick={() => deactivate(user.id)}>Deactivate</button>}</div></td></tr>)}</tbody></table></div>
      </section>
      <section className="panel mt-5">
        <div className="section-heading"><div><p className="eyebrow">Machine access</p><h2>API clients</h2></div></div>
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={createApiClient}><input className="field flex-1" type="email" required placeholder="integration@company.com" value={apiClientEmail} onChange={(event) => setApiClientEmail(event.target.value)} /><button className="button-primary">Create API client</button></form>
        <p className="mt-3 text-xs text-slate-500">The key is displayed once. It can authenticate protected endpoints as a Bearer token.</p>
      </section>
      <section className="panel mt-5">
        <div className="section-heading"><div><p className="eyebrow">Evidence / immutable</p><h2>Audit log</h2></div><span className="muted">Read-only</span></div>
        <div className="callout callout-info mb-4"><strong>Append-only record</strong><span>Audit entries are available for review only. They cannot be edited or deleted.</span></div>
        <div className="overflow-x-auto"><table className="data-table"><thead><tr><th>Sequence</th><th>Event</th><th>Case</th><th>Actor</th><th>Occurred</th></tr></thead><tbody>{events.map((event) => <tr key={`${event.id}-${event.sequence_no}`}><td className="font-mono text-xs text-slate-500">{event.sequence_no}</td><td className="font-semibold text-white">{event.event_type}</td><td className="font-mono text-xs">{event.case_id || '—'}</td><td>{event.actor_type}{event.actor_id ? ` · ${event.actor_id}` : ''}</td><td>{formatDate(event.occurred_at)}</td></tr>)}</tbody></table></div>
      </section>
    </div>
  );
}