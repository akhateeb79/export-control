import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';

export default function Setup() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [available, setAvailable] = useState(null);
  const [invitedUser, setInvitedUser] = useState(null);
  const [form, setForm] = useState({ email: '', password: '' });
  const [state, setState] = useState({ busy: false, error: '' });

  useEffect(() => {
    apiFetch(token ? `/api/setup?token=${encodeURIComponent(token)}` : '/api/setup')
      .then((result) => {
        if (!result.available) {
          if (token) {
            setState({ busy: false, error: 'This setup link is invalid, expired, or already used.' });
            setAvailable(false);
          } else navigate('/login', { replace: true });
        } else {
          setInvitedUser(result.user || null);
          setAvailable(true);
        }
      })
      .catch((error) => setState({ busy: false, error: error.message }));
  }, [navigate, token]);

  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, error: '' });
    try {
      await apiFetch('/api/setup', {
        method: 'POST',
        body: JSON.stringify(token ? { token, password: form.password } : form)
      });
      navigate('/login', { replace: true });
    } catch (error) {
      if (error.status === 409 || error.body?.error?.code === 'SETUP_ALREADY_COMPLETED') {
        navigate('/login', { replace: true });
        return;
      }
      setState({ busy: false, error: errorMessage(error) });
    }
  }

  if (available === null && !state.error) {
    return <main className="min-h-screen bg-ink px-5 py-10 text-slate-100"><div className="mx-auto max-w-md pt-24 text-center text-sm text-slate-400">Checking setup status…</div></main>;
  }

  return (
    <main className="min-h-screen bg-ink px-5 py-10 text-slate-100">
      <div className="mx-auto flex min-h-[80vh] max-w-xl items-center justify-center">
        <form className="w-full rounded-3xl border border-white/10 bg-slate-950/75 p-7 shadow-2xl shadow-cyan-950/20 sm:p-10" onSubmit={submit}>
          <Link className="eyebrow text-cyan-200 hover:text-white" to="/login">Control Desk / {token ? 'account invitation' : 'first-run setup'}</Link>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight text-white">{token ? 'Create your password' : 'Create your administrator'}</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">{token ? `Set credentials for ${invitedUser?.email || 'your invited account'}${invitedUser?.role ? ` (${invitedUser.role})` : ''}. This link can be used once.` : 'This one-time setup creates the first SUPER_ADMIN account for the workspace. Choose credentials you control.'}</p>
          <div className="mt-8 grid gap-5">
            {!token && <label className="field-label">Email<input className="field" type="email" autoComplete="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>}
            <label className="field-label">Password<input className="field" type="password" autoComplete="new-password" minLength={12} required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><span className="text-xs font-normal text-slate-500">Use at least 12 characters.</span></label>
          </div>
          {state.error && <div className="mt-5 callout callout-danger">{state.error}</div>}
          <button className="button-primary mt-7 w-full" disabled={state.busy || available === false}>{state.busy ? 'Creating credentials…' : token ? 'Create password' : 'Create administrator'}</button>
          <p className="mt-5 text-center text-xs text-slate-500">Already initialized? <Link className="text-cyan-200 hover:text-white" to="/login">Return to login</Link></p>
        </form>
      </div>
    </main>
  );
}