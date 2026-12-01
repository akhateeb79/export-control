'use strict';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { getSession } from '../lib/auth';
import RecommendedActionsPanel from '../components/RecommendedActionsPanel';

const tabs = [['ALL', 'All actions'], ['IMMEDIATE', 'Immediate'], ['FOLLOW_UP', 'Follow-up'], ['PROGRAMME', 'Programme']];

function KpiCell({ label, value, accent }) {
  return (
    <div className="cd-card" style={{ padding: '12px 16px', textAlign: 'center' }}>
      <div style={{ fontSize: 20, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: accent || 'var(--cd-text-primary)' }}>{value}</div>
      <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginTop: 4 }}>{label}</div>
    </div>
  );
}

export default function RecommendedActions() {
  const [tab, setTab] = useState('ALL');
  const [filters, setFilters] = useState({ status: '', category: '', responsible: '', overdue: false });
  const [payload, setPayload] = useState({ actions: [], counts: {} });
  const [state, setState] = useState({ loading: true, error: '' });
  const [evaluating, setEvaluating] = useState(false);
  const role = getSession()?.user?.role;
  const canEdit = ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN'].includes(role);

  async function load() {
    setState({ loading: true, error: '' });
    try {
      const params = new URLSearchParams({ limit: '500' });
      if (tab !== 'ALL') params.set('urgency', tab);
      if (filters.status) params.set('status', filters.status);
      if (filters.category) params.set('category', filters.category);
      if (filters.responsible) params.set('responsible', filters.responsible);
      if (filters.overdue) params.set('overdue_only', 'true');
      const result = await apiFetch(`/api/v1/recommended-actions?${params}`);
      setPayload(result);
    } catch (error) {
      setState({ loading: false, error: error.message }); return;
    }
    setState({ loading: false, error: '' });
  }

  useEffect(() => { load(); }, [tab, filters.status, filters.category, filters.responsible, filters.overdue]);

  async function evaluatePortfolio() {
    setEvaluating(true);
    try {
      await apiFetch('/api/v1/recommended-actions/evaluate-portfolio', { method: 'POST' });
      await load();
    } catch (error) { setState({ loading: false, error: error.message }); }
    finally { setEvaluating(false); }
  }

  if (state.loading) return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', padding: 24 }}>
      <div style={{ fontSize: 12, color: 'var(--cd-text-muted)' }}>Loading recommended actions…</div>
    </div>
  );

  if (state.error) return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', padding: 24 }}>
      <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{state.error}</div>
    </div>
  );

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Page header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Compliance / action centre</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>Compliance Action Centre</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Prioritised next steps generated from immutable case evidence, portfolio patterns, and BAFA ICP requirements.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {role === 'COMPLIANCE_ADMIN' && (
            <button className="cd-btn cd-btn-secondary" disabled={evaluating} onClick={evaluatePortfolio}>
              {evaluating ? 'Evaluating…' : 'Evaluate portfolio'}
            </button>
          )}
          <Link className="cd-btn cd-btn-secondary" to="/cases/registry">Open case registry</Link>
        </div>
      </div>

      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* KPI ribbon */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12 }}>
          <KpiCell label="Overdue" value={payload.counts?.overdue || 0} accent="var(--cd-status-blocked-text)" />
          <KpiCell label="Due Today" value={payload.counts?.due_today || 0} accent="var(--cd-status-ceco-text)" />
          <KpiCell label="Due This Week" value={payload.counts?.due_this_week || 0} />
          <KpiCell label="Resolved This Month" value={payload.counts?.resolved_this_month || 0} accent="var(--cd-status-approved-text)" />
        </div>

        {/* Tab bar */}
        <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--cd-border-default)', paddingBottom: 0 }}>
          {tabs.map(([value, label]) => (
            <button key={value} onClick={() => setTab(value)} style={{ padding: '8px 14px', fontSize: 11, fontWeight: tab === value ? 700 : 500, color: tab === value ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)', background: 'none', border: 'none', borderBottom: tab === value ? '2px solid var(--cd-accent-primary)' : '2px solid transparent', cursor: 'pointer', marginBottom: -1, fontFamily: 'var(--cd-font-mono)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {label}
              {value !== 'ALL' && (
                <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 8, background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-muted)' }}>
                  {payload.actions.filter(item => item.urgency === value && !['RESOLVED', 'DISMISSED', 'AUTO_CREATED_ICP'].includes(item.status)).length}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="cd-card" style={{ padding: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10, alignItems: 'end' }}>
            <select className="cd-input" value={filters.status} onChange={e => setFilters(c => ({ ...c, status: e.target.value }))}>
              <option value="">Open actions</option>
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="ESCALATED">Escalated</option>
              <option value="RESOLVED">Resolved</option>
              <option value="DISMISSED">Dismissed</option>
            </select>
            <select className="cd-input" value={filters.category} onChange={e => setFilters(c => ({ ...c, category: e.target.value }))}>
              <option value="">All categories</option>
              <option value="LEGAL">Legal</option>
              <option value="SCREENING">Screening</option>
              <option value="CLASSIFICATION">Classification</option>
              <option value="END_USE">End use</option>
              <option value="DOCUMENTATION">Documentation</option>
              <option value="CECO_REVIEW">CECO review</option>
              <option value="LICENCE">Licence</option>
              <option value="TRAINING">Training</option>
              <option value="PROGRAMME">Programme</option>
              <option value="WORKFLOW">Workflow</option>
              <option value="CALIBRATION">Calibration</option>
            </select>
            <select className="cd-input" value={filters.responsible} onChange={e => setFilters(c => ({ ...c, responsible: e.target.value }))}>
              <option value="">All responsible roles</option>
              <option value="CECO">CECO</option>
              <option value="COMPLIANCE_OFFICER">Officer</option>
              <option value="COMPLIANCE_ADMIN">Admin</option>
              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--cd-text-muted)', cursor: 'pointer' }}>
              <input type="checkbox" checked={filters.overdue} onChange={e => setFilters(c => ({ ...c, overdue: e.target.checked })) } />
              Overdue only
            </label>
          </div>
        </div>

        <RecommendedActionsPanel actions={payload.actions} canEdit={canEdit} onRefresh={load} title={tab === 'ALL' ? 'Open action queue' : `${tabs.find(([v]) => v === tab)?.[1]} actions`} />

        {/* BAFA ICP info callout */}
        <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', fontSize: 11, color: 'var(--cd-text-secondary)', display: 'flex', gap: 10 }}>
          <strong style={{ color: 'var(--cd-text-primary)', whiteSpace: 'nowrap' }}>BAFA ICP link</strong>
          <span>Programme-level actions can create corrective actions in your BAFA ICP programme when resolved, improving the relevant criterion evidence.</span>
        </div>
      </div>
    </div>
  );
}
