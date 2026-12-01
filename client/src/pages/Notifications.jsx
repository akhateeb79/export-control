'use strict';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { EmptyState, ErrorState, RiskBadge, Skeleton, Toast } from '../components/Ui';

const FILTERS = [['all', 'All'], ['unread', 'Unread'], ['priority', 'High / critical']];

export default function Notifications() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, total_unread: 0, limit: 25 });
  const [state, setState] = useState({ loading: true, error: '' });
  const [toast, setToast] = useState(null);

  async function load() {
    setState({ loading: true, error: '' });
    try {
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (filter === 'unread') params.set('unread_only', 'true');
      if (filter === 'priority') params.set('severity', 'HIGH,CRITICAL');
      const result = await apiFetch(`/api/v1/notifications?${params}`);
      setItems(result.findings || []);
      setMeta({ total: result.total || 0, total_unread: result.total_unread || 0, limit: result.limit || 25 });
      setState({ loading: false, error: '' });
    } catch (error) { setState({ loading: false, error: error.message }); }
  }

  useEffect(() => { load(); }, [filter, page]);
  useEffect(() => { if (page !== 1) setPage(1); }, [filter]);

  async function markRead(item, goToFinding = false) {
    if (!item.is_read) {
      try {
        await apiFetch(`/api/v1/notifications/${item.id}/read`, { method: 'POST' });
        setItems(current => current.map(entry => entry.id === item.id ? { ...entry, is_read: true } : entry));
        setMeta(current => ({ ...current, total_unread: Math.max(0, current.total_unread - 1) }));
      } catch (error) { setToast({ message: error.message, tone: 'error' }); return; }
    }
    if (goToFinding) navigate('/icp/audit');
  }

  async function markAllRead() {
    try {
      await apiFetch('/api/v1/notifications/read-all', { method: 'POST' });
      setItems(current => current.map(item => ({ ...item, is_read: true })));
      setMeta(current => ({ ...current, total_unread: 0 }));
      setToast({ message: 'All notifications marked as read', tone: 'success' });
    } catch (error) { setToast({ message: error.message, tone: 'error' }); }
  }

  if (state.loading) return <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', padding: 24 }}><Skeleton rows={7} /></div>;
  if (state.error) return <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', padding: 24 }}><ErrorState message={state.error} onRetry={load} /></div>;

  const pageCount = Math.max(1, Math.ceil(meta.total / meta.limit));

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Page header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>Workspace / alerts</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>Notifications</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Review programme findings and compliance alerts that need follow-up.</p>
        </div>
        <button className="cd-btn cd-btn-secondary" onClick={markAllRead} disabled={meta.total_unread === 0}>Mark all read</button>
      </div>

      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Tab/filter bar */}
        <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--cd-border-default)' }}>
          {FILTERS.map(([value, label]) => (
            <button key={value} onClick={() => { setFilter(value); setPage(1); }} style={{ padding: '8px 14px', fontSize: 11, fontWeight: filter === value ? 700 : 500, color: filter === value ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)', background: 'none', border: 'none', borderBottom: filter === value ? '2px solid var(--cd-accent-primary)' : '2px solid transparent', cursor: 'pointer', marginBottom: -1, fontFamily: 'var(--cd-font-mono)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {label}
              {value === 'unread' && meta.total_unread > 0 && (
                <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 8, background: 'var(--cd-status-blocked-bg)', color: 'var(--cd-status-blocked-text)' }}>{meta.total_unread}</span>
              )}
            </button>
          ))}
        </div>

        {/* Notifications list */}
        <div className="cd-card" style={{ padding: 0, overflow: 'hidden' }}>
          {items.length ? items.map((item, i) => (
            <article key={item.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 14, padding: '14px 18px', borderBottom: i < items.length - 1 ? '1px solid var(--cd-border-subtle)' : 'none', background: item.is_read ? 'transparent' : 'var(--cd-bg-surface-raised)' }}>
              <div style={{ paddingTop: 2 }}><RiskBadge value={item.severity} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', margin: '0 0 4px' }}>
                  {String(item.finding_type || 'Compliance finding').replaceAll('_', ' ')}
                  {!item.is_read && <span style={{ marginLeft: 8, width: 6, height: 6, borderRadius: '50%', background: 'var(--cd-accent-primary)', display: 'inline-block', verticalAlign: 'middle' }} />}
                </h2>
                <p style={{ fontSize: 11, color: 'var(--cd-text-secondary)', margin: '0 0 4px', lineHeight: 1.5 }}>{item.recommendation || item.detail || 'Review this finding and record the appropriate action.'}</p>
                <span style={{ fontSize: 10, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
                  {item.created_at ? new Date(item.created_at).toLocaleString() : 'Recent'} · {item.is_read ? 'Read' : 'Unread'}
                </span>
              </div>
              <button className="cd-btn cd-btn-secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }} onClick={() => markRead(item, true)}>View →</button>
            </article>
          )) : (
            <div style={{ padding: 24 }}>
              <EmptyState
                title="No notifications — all clear"
                description={filter === 'unread' ? 'You have no unread notifications.' : 'New compliance findings will appear here.'}
              />
            </div>
          )}
        </div>

        {/* Pagination */}
        {pageCount > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'center', paddingTop: 8 }}>
            <button className="cd-btn cd-btn-secondary" disabled={page <= 1} onClick={() => setPage(v => v - 1)}>Previous</button>
            <span style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>Page {page} of {pageCount}</span>
            <button className="cd-btn cd-btn-secondary" disabled={page >= pageCount} onClick={() => setPage(v => v + 1)}>Next</button>
          </div>
        )}
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
