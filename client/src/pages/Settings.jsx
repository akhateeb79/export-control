import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import { getSession, setSession } from '../lib/auth';
import { ErrorState, Skeleton, Toast } from '../components/Ui';

const tabs = [['profile', 'Profile'], ['security', 'Security'], ['notifications', 'Notifications'], ['appearance', 'Appearance']];
const preferenceOptions = [
  ['CASE_STATE_CHANGED', 'Case decisions requiring my attention'],
  ['CASE_REVIEW_REQUIRED', 'CECO review requests'],
  ['AUDIT_FINDING_HIGH', 'High-severity compliance alerts'],
  ['TRAINING_EXPIRY', 'Training expiry reminders'],
  ['AUDIT_FINDING_DAILY_DIGEST', 'Daily digest']
];

function sessionLabel(userAgent) {
  const value = String(userAgent || '');
  if (/iphone|ipad|android/i.test(value)) return 'Mobile browser';
  if (/edg/i.test(value)) return 'Microsoft Edge';
  if (/chrome/i.test(value)) return 'Google Chrome';
  if (/firefox/i.test(value)) return 'Mozilla Firefox';
  if (/safari/i.test(value)) return 'Safari';
  return value ? 'Web browser' : 'Unknown device';
}

function errorMessage(error) {
  return error.body?.error?.details?.fields?.length ? `${error.message}: ${error.body.error.details.fields.join(', ')}` : error.message;
}

export default function Settings({ onSessionUpdate }) {
  const initial = getSession()?.user || {};
  const [tab, setTab] = useState('profile');
  const [profile, setProfile] = useState({ full_name: initial.full_name || initial.display_name || '', job_title: initial.job_title || '' });
  const [preferences, setPreferences] = useState({});
  const [sessions, setSessions] = useState([]);
  const [password, setPassword] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [appearance, setAppearance] = useState(localStorage.getItem('app-theme') || 'dark');
  const [state, setState] = useState({ loading: true, error: '' });
  const [securityState, setSecurityState] = useState({ loading: false, error: '' });
  const [saving, setSaving] = useState(false);
  const [savedPreference, setSavedPreference] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toast, setToast] = useState(null);

  async function loadProfile() {
    setState({ loading: true, error: '' });
    try {
      const result = await apiFetch('/api/v1/users/me');
      const user = result.user || {};
      setProfile({ full_name: user.full_name || user.display_name || '', job_title: user.job_title || '' });
      setPreferences(user.notification_preferences || {});
      const nextSession = setSession(user);
      if (onSessionUpdate) onSessionUpdate(nextSession);
      setState({ loading: false, error: '' });
    } catch (error) {
      setState({ loading: false, error: errorMessage(error) });
    }
  }

  async function loadSessions() {
    setSecurityState({ loading: true, error: '' });
    try {
      const result = await apiFetch('/api/v1/users/me/sessions');
      setSessions(result.sessions || []);
      setSecurityState({ loading: false, error: '' });
    } catch (error) {
      setSecurityState({ loading: false, error: errorMessage(error) });
    }
  }

  useEffect(() => { loadProfile(); }, []);
  useEffect(() => { if (tab === 'security') loadSessions(); }, [tab]);

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await apiFetch('/api/v1/users/me/profile', { method: 'PATCH', body: JSON.stringify(profile) });
      const nextSession = setSession(result.user);
      if (onSessionUpdate) onSessionUpdate(nextSession);
      setToast({ message: 'Profile updated', tone: 'success' });
    } catch (error) {
      setToast({ message: errorMessage(error), tone: 'error' });
    } finally { setSaving(false); }
  }

  async function changePassword(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/v1/users/me/password', { method: 'PATCH', body: JSON.stringify(password) });
      setPassword({ current_password: '', new_password: '', confirm_password: '' });
      setToast({ message: 'Password changed — other sessions have been signed out', tone: 'success' });
      await loadSessions();
    } catch (error) {
      setSecurityState((current) => ({ ...current, error: errorMessage(error) }));
    } finally { setSaving(false); }
  }

  async function markOtherSessions() {
    setConfirmOpen(false);
    try {
      const result = await apiFetch('/api/v1/users/me/sessions/others', { method: 'DELETE' });
      setToast({ message: `${result.invalidated_count || 0} other session(s) signed out`, tone: 'success' });
      await loadSessions();
    } catch (error) {
      setToast({ message: errorMessage(error), tone: 'error' });
    }
  }

  async function updatePreference(eventType, field, checked) {
    const next = { ...preferences, [eventType]: { ...(preferences[eventType] || {}), [field]: checked } };
    setPreferences(next);
    setSavedPreference('');
    try {
      await apiFetch('/api/v1/users/me/notification-preferences', { method: 'PATCH', body: JSON.stringify({ preferences: next }) });
      setSavedPreference(eventType);
      window.setTimeout(() => setSavedPreference(''), 1600);
    } catch (error) {
      setToast({ message: errorMessage(error), tone: 'error' });
    }
  }

  function saveAppearance(event) {
    event.preventDefault();
    localStorage.setItem('app-theme', appearance);
    document.documentElement.dataset.appTheme = appearance;
    setToast({ message: 'Appearance saved.', tone: 'success' });
  }

  const tenantName = useMemo(() => getSession()?.user?.tenant_name || 'Current organisation', [state.loading]);
  const S = { page: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' } };
  if (state.loading) return <div style={S.page}><div style={{ padding: 24 }}><Skeleton rows={6} /></div></div>;
  if (state.error) return <div style={S.page}><div style={{ padding: 24 }}><ErrorState message={state.error} onRetry={loadProfile} /></div></div>;

  return <div style={S.page}><div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px' }}><div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Workspace / account</div><h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>Settings</h1><p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Manage your profile, security preferences, notifications, and display settings.</p></div><div style={{ padding: 24, display: 'flex', gap: 24 }}><nav style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 140 }} aria-label="Settings sections">{tabs.map(([id, label]) => <button key={id} onClick={() => setTab(id)} style={{ padding: '7px 12px', textAlign: 'left', fontSize: 12, fontWeight: tab === id ? 700 : 400, color: tab === id ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)', background: tab === id ? 'var(--cd-bg-surface-raised)' : 'none', border: 'none', borderRadius: 5, cursor: 'pointer' }}>{label}</button>)}</nav><section className="cd-card" style={{ flex: 1, padding: 20 }}>
    {tab === 'profile' && <form onSubmit={saveProfile}><div className="section-heading"><div><p className="eyebrow">Identity</p><h2>Profile</h2></div></div><div className="settings-form-grid"><label className="field-label">Full name<input className="field" required value={profile.full_name} onChange={(event) => setProfile({ ...profile, full_name: event.target.value })} /></label><label className="field-label">Email address<input className="field field-readonly" readOnly value={initial.email || ''} /></label><label className="field-label">Job title<input className="field" value={profile.job_title} onChange={(event) => setProfile({ ...profile, job_title: event.target.value })} /></label><div className="field-label">Role<span className="settings-readonly">{initial.role || '—'}</span></div><div className="field-label">Tenant<span className="settings-readonly">{tenantName}</span></div></div><button className="cd-btn cd-btn-primary mt-7" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></form>}
    {tab === 'security' && <div><div className="section-heading"><div><p className="eyebrow">Access protection</p><h2>Security</h2></div></div>{securityState.error && <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12, marginBottom: 16 }}>{securityState.error}</div>}<form className="settings-security-form" onSubmit={changePassword}><h3>Change password</h3><div className="settings-form-grid"><label className="field-label">Current password<input className="field" type="password" required value={password.current_password} onChange={(event) => setPassword({ ...password, current_password: event.target.value })} /></label><label className="field-label">New password<input className="field" type="password" required minLength="8" value={password.new_password} onChange={(event) => setPassword({ ...password, new_password: event.target.value })} /></label><label className="field-label">Confirm new password<input className="field" type="password" required value={password.confirm_password} onChange={(event) => setPassword({ ...password, confirm_password: event.target.value })} /></label></div><p className="settings-muted">Use at least 8 characters, including one uppercase letter and one number.</p><button className="cd-btn cd-btn-primary mt-5" disabled={saving}>{saving ? 'Updating…' : 'Change password'}</button></form><div className="settings-security-card"><div><h3>Active sessions</h3><p>Review current devices and sign out sessions you no longer recognise.</p></div><button className="cd-btn cd-btn-secondary" onClick={() => setConfirmOpen(true)} disabled={sessions.filter((session) => !session.is_current).length === 0}>Sign out all other sessions</button></div>{securityState.loading ? <Skeleton rows={3} className="mt-4" /> : <div className="session-list">{sessions.map((session) => <div className="session-row" key={session.id}><div><strong>{sessionLabel(session.user_agent)}</strong>{session.is_current && <span className="ui-badge ui-badge-success ml-2">This device</span>}<p>{session.ip_address || 'IP unavailable'} · Last active {session.last_active_at ? new Date(session.last_active_at).toLocaleString() : 'Unknown'}</p></div><code>{session.id.slice(0, 8)}</code></div>)}</div>}</div>}
    {tab === 'notifications' && <div><div className="section-heading"><div><p className="eyebrow">Delivery preferences</p><h2>Notifications</h2><p className="settings-muted">Changes save immediately. Email delivery remains subject to the platform emergency controls.</p></div></div><div className="toggle-list">{preferenceOptions.map(([eventType, label]) => { const value = preferences[eventType] || {}; return <div className="preference-row" key={eventType}><div><strong>{label}</strong><span>{savedPreference === eventType ? 'Saved' : eventType}</span></div><label className="toggle-row"><span>In-app</span><input type="checkbox" checked={value.in_app !== false} onChange={(event) => updatePreference(eventType, 'in_app', event.target.checked)} /></label><label className="toggle-row"><span>Email</span><input type="checkbox" checked={value.email !== false} onChange={(event) => updatePreference(eventType, 'email', event.target.checked)} /></label></div>; })}</div></div>}
    {tab === 'appearance' && <form onSubmit={saveAppearance}><div className="section-heading"><div><p className="eyebrow">Display</p><h2>Appearance</h2></div></div><div className="appearance-options">{['light', 'dark', 'system'].map((option) => <label className={`appearance-option ${appearance === option ? 'selected' : ''}`} key={option}><input type="radio" name="theme" value={option} checked={appearance === option} onChange={(event) => setAppearance(event.target.value)} /><strong>{option[0].toUpperCase() + option.slice(1)}</strong><span>{option === 'system' ? 'Follow your device preference' : `${option} workspace theme`}</span></label>)}</div><p className="settings-muted">Language: English (available language)</p><button className="cd-btn cd-btn-primary mt-7">Save appearance</button></form>}
  </section></div>{confirmOpen && <div className="confirm-backdrop" role="dialog" aria-modal="true"><div className="confirm-dialog"><div className="confirm-icon">!</div><h3>Sign out all other sessions?</h3><p>Every other active browser session will need to sign in again.</p><div className="confirm-actions"><button className="cd-btn cd-btn-secondary" onClick={() => setConfirmOpen(false)}>Cancel</button><button className="cd-btn cd-btn-destructive" onClick={markOtherSessions}>Sign out others</button></div></div></div>}<Toast toast={toast} onClose={() => setToast(null)} /></div>;
}