import { useState } from 'react';
import { apiFetch } from '../lib/api';
import { Icon } from '../components/Ui';

const categories = [
  ['SANCTIONS_CONCERN', 'Sanctions concern'],
  ['CLASSIFICATION_CONCERN', 'Export classification concern'],
  ['PROCEDURE_VIOLATION', 'Procedure violation'],
  ['STAFF_CONDUCT', 'Staff conduct'],
  ['OTHER', 'Other']
];

export default function Whistleblower() {
  const [form, setForm] = useState({ tenant_id: '', category: 'SANCTIONS_CONCERN', description: '' });
  const [state, setState] = useState({ busy: false, error: '', report: null });
  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, error: '', report: null });
    try {
      const result = await apiFetch('/api/v1/icp/whistleblower', { method: 'POST', body: JSON.stringify(form) });
      setState({ busy: false, error: '', report: result.report });
    } catch (error) {
      setState({ busy: false, error: 'Submission failed — please try again or contact the compliance team directly', report: null });
    }
  }
  if (state.report) return <main className="public-page"><section className="public-card public-success"><span className="public-check"><Icon name="check" size={28} /></span><h1>Your concern has been submitted</h1><p>A reference number has been generated:</p><code>{state.report.id}</code><p>A Compliance Administrator will review your submission. No identifying information has been stored.</p><p className="public-note">Keep your reference number for your records: <strong>{state.report.id}</strong></p></section></main>;
  return <main className="public-page"><section className="public-card"><p className="public-kicker">Confidential channel</p><h1>Confidential Compliance Concern Submission</h1><p className="public-intro">This form allows you to report a compliance concern confidentially. Your submission is anonymous — no identifying information is collected or stored. This channel is maintained in accordance with BAFA ICP Criterion 8 requirements.</p><form onSubmit={submit} className="public-form"><label>Organisation reference<input className="public-input" required value={form.tenant_id} onChange={(event) => setForm({ ...form, tenant_id: event.target.value })} placeholder="Enter the organisation reference provided to you" /></label><label>Category<select className="public-input" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Describe your concern<textarea className="public-input public-textarea" required minLength={50} maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Please provide as much detail as possible. Do not include your name or any identifying information." /><span className="public-counter">{form.description.length}/2000</span></label>{state.error && <div className="public-error">{state.error}</div>}<button className="public-submit" disabled={state.busy || form.description.length < 50}>{state.busy ? 'Submitting…' : 'Submit concern'}</button></form></section></main>;
}