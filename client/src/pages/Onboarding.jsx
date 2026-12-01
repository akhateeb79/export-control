import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const steps = [
  ['Organisation', 'Confirm your legal entity and primary compliance contact.'],
  ['ICP programme', 'Record the CECO and programme review dates.'],
  ['Team', 'Invite or identify the people involved in export control.'],
  ['Products', 'Add your initial product and ECCN catalogue.'],
  ['Parties', 'Import or create trusted counterparties.'],
  ['Notifications', 'Choose how status and SLA alerts reach your team.'],
  ['Ready', 'Review the setup and activate your workspace.']
];

export default function Onboarding() {
  const [current, setCurrent] = useState(1);
  const [data, setData] = useState({});
  const [state, setState] = useState({ loading: true, busy: false, error: '' });
  useEffect(() => { apiFetch('/api/v1/features/onboarding').then((result) => { const saved = result.onboarding?.onboarding_data || {}; const step = Object.keys(saved).length ? Math.min(7, Object.keys(saved).length + 1) : 1; setCurrent(step); setData(saved); }).catch((error) => setState({ loading: false, busy: false, error: error.message })).finally(() => setState((value) => ({ ...value, loading: false }))); }, []);
  async function save() {
    setState((value) => ({ ...value, busy: true, error: '' }));
    try { await apiFetch('/api/v1/features/onboarding', { method: 'POST', body: JSON.stringify({ step: current, data: { ...data[`step_${current}`], notes: data[`step_${current}`]?.notes || '' } }) }); if (current < 7) setCurrent((value) => value + 1); } catch (error) { setState((value) => ({ ...value, error: error.message })); } finally { setState((value) => ({ ...value, busy: false })); }
  }
  if (state.loading) return <div className="page"><div className="empty-state">Loading onboarding…</div></div>;
  const stepData = data[`step_${current}`] || {};
  return <div className="page"><header className="page-header"><div><p className="eyebrow">Workspace setup</p><h1>Seven-step onboarding</h1><p className="page-subtitle">Complete the essentials before your first compliance case.</p></div></header>{state.error && <div className="callout callout-danger mb-5">{state.error}</div>}<div className="grid gap-5 lg:grid-cols-[220px_1fr]"><aside className="panel"><ol className="space-y-2">{steps.map(([title], index) => <li key={title} className={`rounded-xl px-3 py-3 text-sm ${current === index + 1 ? 'bg-cyan-300/10 text-cyan-100' : index + 1 < current ? 'text-emerald-300' : 'text-slate-500'}`}><span className="mr-2 font-mono">{String(index + 1).padStart(2, '0')}</span>{title}</li>)}</ol></aside><section className="panel"><p className="eyebrow">Step {current} of 7</p><h2 className="mt-2 text-2xl font-semibold text-white">{steps[current - 1][0]}</h2><p className="mt-2 text-sm leading-6 text-slate-400">{steps[current - 1][1]}</p><textarea className="field mt-6 min-h-40" placeholder="Record notes or the information you want your team to complete for this step…" value={stepData.notes || ''} onChange={(event) => setData({ ...data, [`step_${current}`]: { ...stepData, notes: event.target.value } })} /><div className="mt-6 flex justify-between"><button className="button-secondary" disabled={current === 1} onClick={() => setCurrent((value) => value - 1)}>← Back</button><button className="button-primary" disabled={state.busy} onClick={save}>{state.busy ? 'Saving…' : current === 7 ? 'Complete onboarding' : 'Save and continue →'}</button></div></section></div></div>;
}