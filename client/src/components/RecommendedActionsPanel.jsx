import { useState } from 'react';
import { apiFetch } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';

function urgencyClass(value) {
  return `recommended-action-${String(value || 'follow_up').toLowerCase()}`;
}

function ActionRow({ item, canEdit, onChanged, compact = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showIcpForm, setShowIcpForm] = useState(false);
  const [criterion, setCriterion] = useState(item.icp_criterion || '');
  const [dueDate, setDueDate] = useState('');
  const [severity, setSeverity] = useState(item.urgency === 'IMMEDIATE' ? 'CRITICAL' : item.urgency === 'PROGRAMME' ? 'MAJOR' : 'MINOR');
  async function update(status, extra = {}) {
    setBusy(true); setError('');
    try {
      await apiFetch(`/api/v1/recommended-actions/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...extra })
      });
      onChanged();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally { setBusy(false); }
  }
  const overdue = item.overdue || (item.deadline_at && new Date(item.deadline_at) < new Date() && ['OPEN', 'IN_PROGRESS', 'ESCALATED'].includes(item.status));
  return <article className={`recommended-action-row ${urgencyClass(item.urgency)} ${overdue ? 'recommended-action-overdue' : ''}`}>
    <div className="recommended-action-marker">{item.urgency === 'IMMEDIATE' ? '!' : item.urgency === 'PROGRAMME' ? '◎' : '→'}</div>
    <div className="recommended-action-main">
      <div className="flex flex-wrap items-center gap-2"><strong>{item.title}</strong><span className="recommended-action-tag">{String(item.category || '').replaceAll('_', ' ')}</span>{overdue && <span className="recommended-action-overdue-tag">OVERDUE</span>}</div>
      {!compact && <p>{item.description}</p>}
      <div className="recommended-action-meta"><span>{item.responsible_role?.replaceAll('_', ' ')}</span>{item.deadline_at && <span>Due {new Date(item.deadline_at).toLocaleDateString()}</span>}{item.case_ref && <span>{item.case_ref}</span>}<span>{String(item.status).replaceAll('_', ' ')}</span></div>
      {error && <p className="text-sm text-rose-300">{error}</p>}
    </div>
    {canEdit && ['OPEN', 'IN_PROGRESS', 'ESCALATED'].includes(item.status) && <div className="recommended-action-controls">
      <button className="button-quiet" disabled={busy} onClick={() => update('IN_PROGRESS')}>{busy ? 'Saving…' : 'Start'}</button>
      <button className="button-secondary" disabled={busy} onClick={() => setShowIcpForm((current) => !current)}>Create ICP action</button>
      {!item.auto_create_corrective_action && <button className="button-primary" disabled={busy} onClick={() => { const notes = window.prompt('Resolution notes (at least 20 characters)'); if (notes) update('RESOLVED', { resolution_notes: notes }); }}>Resolve</button>}
      <button className="button-quiet" disabled={busy} onClick={() => { const reason = window.prompt('Why is this action being dismissed?'); if (reason) update('DISMISSED', { dismissed_reason: reason }); }}>Dismiss</button>
    </div>}
    {showIcpForm && <div className="recommended-action-icp-form"><label>BAFA Criterion<input className="field" type="number" min="1" max="9" value={criterion} onChange={(event) => setCriterion(event.target.value)} /></label><label>Due date<input className="field" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label><label>Severity<select className="field" value={severity} onChange={(event) => setSeverity(event.target.value)}><option>MINOR</option><option>MAJOR</option><option>CRITICAL</option></select></label><button className="button-primary" disabled={busy || !criterion} onClick={() => update('RESOLVED', { resolution_notes: 'Reviewed and converted to an ICP corrective action.', create_icp_action: true, criterion_reference: Number(criterion), ...(dueDate ? { due_date: dueDate } : {}), severity })}>Save ICP action</button></div>}
  </article>;
}

export function RecommendedActionsPanel({ actions = [], canEdit = false, onRefresh = () => {}, compact = false, title = 'Recommended actions' }) {
  const openActions = actions.filter((item) => !['RESOLVED', 'DISMISSED', 'AUTO_CREATED_ICP'].includes(item.status));
  const visibleActions = actions.filter((item) => item.status !== 'DISMISSED');
  const dismissedCount = actions.filter((item) => item.status === 'DISMISSED').length;
  return <section className="panel recommended-actions-panel">
    <div className="section-heading"><div><p className="eyebrow">Evidence-led next steps</p><h2>{title}</h2></div><span className="count-badge">{openActions.length}</span></div>
    {visibleActions.length ? <div className="recommended-action-list">{visibleActions.map((item) => <ActionRow key={item.id} item={item} canEdit={canEdit} onChanged={onRefresh} compact={compact} />)}</div> : <div className="empty-state">No recommended actions — this scope is clear.</div>}
    {dismissedCount > 0 && <details className="recommended-dismissed"><summary>{dismissedCount} dismissed action{dismissedCount === 1 ? '' : 's'}</summary><div className="recommended-action-list">{actions.filter((item) => item.status === 'DISMISSED').map((item) => <ActionRow key={item.id} item={item} canEdit={false} onChanged={onRefresh} compact />)}</div></details>}
  </section>;
}

export default RecommendedActionsPanel;